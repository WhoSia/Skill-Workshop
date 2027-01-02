---
name: virtual-brain
description: Link several knowledge domains into one connected memory: a single entry per domain, SOLID buckets, bidirectional backlinks, a zero orphan and zero broken-link gate, and explicit cross-domain transfers. Use when a knowledge base spans fields that should reach each other.
---

# VIRTUAL-BRAIN — candidate connected-knowledge skill

Give a knowledge base the shape of one brain rather than separate folders. Every domain keeps its own rooms; links, gates and transfers make knowledge from one room reachable and checkable from another.

## One brain, separate rooms

- Keep only entry documents at the root, one per domain. Inside a domain use a small fixed set of buckets by responsibility — entry, sources, notes, active state, archive — so a reader, human or agent, always knows where a new page goes.
- Apply SOLID at folder scale: one responsibility per bucket (SRP); a new domain or year is added by configuration, not by editing existing checkers (OCP); every bucket exposes the same manifest or command interface (LSP); a reader gets only the arguments its role requires (ISP); paths and rules come from one config file, not from constants spread through scripts (DIP).
- Each fact has one canonical owner. Other rooms link to it and never copy it into a second authority; a copy must be marked as a projection with its source.

## Connect both ways

- A link is created in both directions: when page A cites B, B carries a return link and one line saying why. A one-way link is an unfinished link.
- Gate before calling a knowledge base tidy: zero broken links, zero orphans other than declared root entries, zero one-way pairs, and page length within the declared limit. Run the deterministic link audit and treat its finding list as the definition of organized; re-run after every batch of edits.
- Add a link only when the relation is true in the content. An orphan that is intentional gets a declared reason, not a fake link. Rename or move a page together with its inbound links.

## Transfer across domains

- Keep an explicit transfer layer naming methods that carry over: a premise → counterexample → revision loop in fiction can be the hypothesis → falsifier → rewrite loop of a paper, and a validation ledger built in one domain can seed another.
- A transfer is recorded as an analogy candidate with source page, target page and the condition under which it holds. It suggests a method; it never becomes evidence in the target domain and never merges authority across domains.

## Result

Return the domain map (root entries and buckets), the audit counts for broken links, orphans and one-way pairs, the transfers recorded, and any orphan or conflict left with its reason.
