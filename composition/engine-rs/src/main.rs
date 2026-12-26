use std::io::Read;
use sw_core::json::{self, Json};
use sw_core::model::{self, EngineError};
use sw_core::compose::compose;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str).unwrap_or("") {
        "version" => {
            println!(
                "{}",
                Json::obj(vec![
                    ("name", Json::s("sw-core")),
                    ("version", Json::s(env!("CARGO_PKG_VERSION"))),
                    ("schema_version", Json::s("1.0")),
                ])
                .to_json()
            );
        }
        "validate-registry" => {
            let text = read_stdin();
            let result = json::parse(&text)
                .map_err(|e| EngineError::new("invalid_json", e))
                .and_then(|value| model::parse_registry(&value));
            match result {
                Ok(reg) => println!(
                    "{}",
                    Json::obj(vec![
                        ("ok", Json::b(true)),
                        ("registry_id", Json::s(reg.registry_id)),
                        ("capabilities", Json::n(reg.capabilities.len() as f64)),
                        ("legacy", Json::n(reg.legacy.len() as f64)),
                    ])
                    .to_json()
                ),
                Err(e) => fail(e),
            }
        }
        "compose" => {
            let text = read_stdin();
            let result = json::parse(&text)
                .map_err(|e| EngineError::new("invalid_json", e))
                .and_then(|envelope| {
                    let registry = envelope
                        .get("registry")
                        .ok_or_else(|| EngineError::new("invalid_request", "envelope.registry is required"))?;
                    let request = envelope
                        .get("request")
                        .ok_or_else(|| EngineError::new("invalid_request", "envelope.request is required"))?;
                    compose(registry, request)
                });
            match result {
                Ok(plan) => println!("{}", plan.to_json()),
                Err(e) => fail(e),
            }
        }
        _ => {
            eprintln!("usage: sw-core <compose|validate-registry|version>");
            std::process::exit(2);
        }
    }
}

fn read_stdin() -> String {
    let mut buf = String::new();
    std::io::stdin().read_to_string(&mut buf).expect("stdin must be UTF-8");
    buf
}

fn fail(e: EngineError) -> ! {
    let out = Json::obj(vec![
        ("ok", Json::b(false)),
        ("error", Json::obj(vec![("code", Json::s(e.code)), ("message", Json::s(e.message))])),
    ]);
    println!("{}", out.to_json());
    std::process::exit(2);
}
