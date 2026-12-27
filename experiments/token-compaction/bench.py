"""DSP-035 offline token-cost benchmark with synthetic receipt fixtures."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from unittest.mock import patch

import tiktoken
from a2acompress.canonical import canonicalize
from a2acompress.protocol import (
    ProtocolOptions,
    decode_session,
    encode_session,
    reconstruction_instructions,
    session_features,
)

ENCODINGS = ("cl100k_base", "o200k_base")
ARMS = ("oracle", "null", "summary", "drop-only", "drop+wire", "backref-only", "drop+backref")
WIRE_OPTIONS = ProtocolOptions(inline_backrefs=True, minimal_instructions=True)
READ_RULE = (
    "Use the supplied original receipt lines as exact evidence. "
    "If a required line is missing, request the complete original record by its id."
)


@dataclass(frozen=True)
class Block:
    key: str
    lines: tuple[str, ...]
    protected: bool = False


@dataclass(frozen=True)
class Receipt:
    name: str
    blocks: tuple[Block, ...]
    probes: tuple[tuple[str, str], ...]
    summary: str


def fixtures() -> tuple[Receipt, ...]:
    repeated = (
        "Retry only after checking the active lease, the pinned source revision, and "
        "the original receipt identifier. Keep unresolved evidence visible."
    )
    korean = (
        "검증 대상과 원본 영수증을 먼저 확인하고, 보류 사유와 다음 검증 조건을 "
        "분리해 기록한다. 검증된 범위 안에서만 결과를 사용한다."
    )
    return (
        Receipt(
            "repetitive-handoff",
            (
                Block("old", ("Earlier check passed at epoch 731.", repeated)),
                Block("obsolete", ("Prior candidate used a retired staging directory.", repeated)),
                Block("noise", ("Formatting pass completed; no evidence changed.", repeated)),
                Block("receipt", ("Receipt digest: d01f77.", repeated), True),
                Block("hold", ("live HOLD: wait for an independent rerun.", repeated), True),
                Block("recent", ("Current shard: granite-6.", repeated, "Validation target: 1173 rows.")),
                Block("last", ("Final gate: zero rejected records.", repeated)),
            ),
            (("old", "Earlier check passed at epoch 731."), ("receipt", "Receipt digest: d01f77."),
             ("hold", "live HOLD: wait for an independent rerun."),
             ("recent", "Validation target: 1173 rows."), ("last", "Final gate: zero rejected records.")),
            "An earlier check succeeded. Verify the current shard against its row target and final gate.",
        ),
        Receipt(
            "multilingual-handoff",
            (
                Block("old", ("입력 버전: 유리-42.", korean)),
                Block("obsolete", ("이전 초안은 교체됨.", korean)),
                Block("noise", ("표 헤더만 변경.", korean)),
                Block("receipt", ("근거 식별자: 근거-7번.", korean), True),
                Block("hold", ("live HOLD: 독립 검증 대기.", korean), True),
                Block("recent", ("재읽기 위치: 23쪽.", korean, "상태 코드: 미확인-3.")),
                Block("last", ("次の確認: 字形の照合。", korean)),
            ),
            (("receipt", "근거 식별자: 근거-7번."), ("hold", "live HOLD: 독립 검증 대기."),
             ("recent", "재읽기 위치: 23쪽."), ("last", "次の確認: 字形の照合。")),
            "입력 버전과 상태 코드는 원본에서 찾고, 글자 모양을 확인한다.",
        ),
        Receipt(
            "short-sparse-handoff",
            (
                Block("old", ("Source tag: fern.",)),
                Block("receipt", ("Receipt: silver-38.",), True),
                Block("hold", ("live HOLD: awaiting access.",), True),
                Block("last", ("Query cap: 12.",)),
            ),
            (("old", "Source tag: fern."), ("receipt", "Receipt: silver-38."),
             ("hold", "live HOLD: awaiting access."), ("last", "Query cap: 12.")),
            "Use the receipt tag and the current query cap.",
        ),
    )


def projection(original: Receipt) -> tuple[Block, ...]:
    """Drop old ordinary blocks and keep at most two whole lines from recent ones."""
    if not isinstance(original, Receipt):
        raise TypeError("Projection requires an original receipt")
    return tuple(
        block if block.protected else Block(block.key, block.lines[:2])
        for index, block in enumerate(original.blocks)
        if block.protected or index >= len(original.blocks) - 3
    )


def records(name: str, blocks: tuple[Block, ...]) -> list[dict]:
    return [
        canonicalize({
            "task": name, "seq": index, "kind": "message", "from": "trace", "to": "cache",
            "id": block.key, "parent": "", "refs": [],
            "body": {"text": "\n".join(block.lines), "protected": block.protected},
        })
        for index, block in enumerate(blocks)
    ]


def jsonl(items: list[dict]) -> str:
    return "\n".join(json.dumps(item, ensure_ascii=False, separators=(",", ":"), sort_keys=True) for item in items)


def evaluate(original: Receipt, encoding: tiktoken.Encoding, arm: str) -> dict:
    originals = records(original.name, original.blocks)
    by_id = {record["id"]: record for record in originals}
    instruction = READ_RULE
    blocks = {
        "oracle": original.blocks,
        "null": (),
        "summary": tuple(b for b in original.blocks if b.protected) + (Block("summary", (original.summary,)),),
        "drop-only": projection(original),
        "drop+wire": projection(original),
        "backref-only": original.blocks,
        "drop+backref": projection(original),
    }[arm]
    retained = records(original.name, blocks)
    payload = jsonl(retained)
    if arm in ("drop+wire", "backref-only", "drop+backref"):
        options = WIRE_OPTIONS.with_flag("inline_backrefs", arm != "drop+wire")
        packet = encode_session(retained, options)
        payload = packet.bootstrap + packet.payload
        instruction += "\n" + reconstruction_instructions(
            options, None, session_features(retained, packet)
        )
        decoded = decode_session(packet.payload, options)
        if jsonl(decoded) != jsonl(retained):
            raise RuntimeError("Canonical transport round trip failed")
        retained = decoded
    visible = {record["id"]: record["body"] for record in retained}
    protected_ids = {block.key for block in original.blocks if block.protected}
    protected_available = sum(visible.get(key) == by_id[key]["body"] for key in protected_ids)
    if arm != "null" and protected_available != len(protected_ids):
        raise RuntimeError("Protected original bytes were lost in projection")
    misses = [
        (key, line) for key, line in original.probes
        if line not in visible.get(key, {}).get("text", "").split("\n")
    ]
    for key, line in misses:
        if line not in by_id[key]["body"]["text"].split("\n"):
            raise RuntimeError("The original receipt cannot satisfy a reread")
    requested = list(dict.fromkeys(key for key, _ in misses))
    count = lambda text: len(encoding.encode_ordinary(text))
    reread = sum(count(f"READ_ORIGINAL {key}") + count(jsonl([by_id[key]])) for key in requested)
    payload_cost, instruction_cost = count(payload), count(instruction)
    return {
        "fixture": original.name, "encoding": encoding.name, "arm": arm,
        "payload": payload_cost, "instructions": instruction_cost, "reread": reread,
        "full_cost": payload_cost + instruction_cost + reread,
        "exact_before_reread": len(original.probes) - len(misses), "probes": len(original.probes),
        "reread_blocks": len(requested), "protected_before_reread": protected_available,
        "protected_total": len(protected_ids),
        "inline_reference_markers": payload.count("${") if arm in ("backref-only", "drop+backref") else 0,
    }


def main() -> None:
    corpus = fixtures()
    snapshot = lambda: tuple(jsonl(records(item.name, item.blocks)) for item in corpus)
    before = snapshot()
    # Prewarm tokenizer caches separately. A missing cache fails here instead of downloading.
    with patch("socket.socket", side_effect=RuntimeError("Benchmark network disabled")):
        encodings = [tiktoken.get_encoding(name) for name in ENCODINGS]
        rows = [evaluate(item, enc, arm) for enc in encodings for item in corpus for arm in ARMS]
    if snapshot() != before:
        raise RuntimeError("Original receipt mutation")
    if any(row["exact_before_reread"] != row["probes"] for row in rows if row["arm"] == "oracle"):
        raise RuntimeError("Oracle must contain every probe")
    if any(row["exact_before_reread"] for row in rows if row["arm"] == "null"):
        raise RuntimeError("Null must contain no probe")
    if not any(row["inline_reference_markers"] for row in rows if row["arm"] == "drop+backref"):
        raise RuntimeError("Combined arm did not exercise inline backreferences")
    output = {
        "fixture_sha256": hashlib.sha256("\n\n".join(before).encode("utf-8")).hexdigest(),
        "tokenizer_version": tiktoken.__version__,
        "rows": rows,
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
