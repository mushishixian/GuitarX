mod db;

use db::{
    AiQaInsertInput, AiQaRecord, AiSettings, AppDb, SpiderImportItem, SpiderLatest, SpiderRunsList,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::Manager;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbStatus {
    pub ok: bool,
    pub backend: &'static str,
    pub db_path: String,
    pub qa_count: i64,
    pub spider_run_count: i64,
}

fn err<T>(e: impl std::fmt::Display) -> Result<T, String> {
    Err(e.to_string())
}

#[tauri::command]
fn db_status(state: tauri::State<'_, AppDb>) -> Result<DbStatus, String> {
    Ok(DbStatus {
        ok: true,
        backend: "rust-sqlite",
        db_path: state.db_path.clone(),
        qa_count: state.count_qa(None).map_err(|e| e.to_string())?,
        spider_run_count: state.count_spider_runs().map_err(|e| e.to_string())?,
    })
}

#[tauri::command]
fn ai_settings_get(state: tauri::State<'_, AppDb>) -> Result<Option<AiSettings>, String> {
    state.get_settings().map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_settings_save(
    state: tauri::State<'_, AppDb>,
    settings: AiSettings,
) -> Result<AiSettings, String> {
    state.save_settings(&settings).map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_qa_list(
    state: tauri::State<'_, AppDb>,
    lesson_id: Option<String>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AiQaRecord>, String> {
    state
        .list_qa(lesson_id.as_deref(), query.as_deref(), limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_qa_insert(
    state: tauri::State<'_, AppDb>,
    input: AiQaInsertInput,
) -> Result<AiQaRecord, String> {
    state.insert_qa(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_qa_delete(state: tauri::State<'_, AppDb>, id: String) -> Result<bool, String> {
    state.delete_qa(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_qa_clear(
    state: tauri::State<'_, AppDb>,
    lesson_id: Option<String>,
) -> Result<i64, String> {
    state
        .clear_qa(lesson_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_qa_count(
    state: tauri::State<'_, AppDb>,
    lesson_id: Option<String>,
) -> Result<i64, String> {
    state
        .count_qa(lesson_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn spider_runs_list(
    state: tauri::State<'_, AppDb>,
    limit: Option<i64>,
) -> Result<SpiderRunsList, String> {
    state.list_spider_runs(limit).map_err(|e| e.to_string())
}

#[tauri::command]
fn spider_run_save(
    state: tauri::State<'_, AppDb>,
    record: Value,
    report: Option<Value>,
) -> Result<bool, String> {
    state
        .save_spider_run(&record, &report)
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn spider_runs_import(
    state: tauri::State<'_, AppDb>,
    items: Vec<SpiderImportItem>,
) -> Result<i64, String> {
    state
        .import_spider_runs(&items)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn spider_report_get(
    state: tauri::State<'_, AppDb>,
    run_id: String,
) -> Result<Option<Value>, String> {
    state
        .get_spider_report(&run_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn spider_latest_report(
    state: tauri::State<'_, AppDb>,
) -> Result<Option<SpiderLatest>, String> {
    state.latest_spider_report().map_err(|e| e.to_string())
}

#[tauri::command]
fn spider_runs_clear(state: tauri::State<'_, AppDb>) -> Result<i64, String> {
    state.clear_spider_runs().map_err(|e| e.to_string())
}

#[tauri::command]
fn pref_get(state: tauri::State<'_, AppDb>, key: String) -> Result<Option<String>, String> {
    state.pref_get(&key).map_err(|e| e.to_string())
}

#[tauri::command]
fn pref_set(state: tauri::State<'_, AppDb>, key: String, value: String) -> Result<bool, String> {
    state.pref_set(&key, &value).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn pref_delete(state: tauri::State<'_, AppDb>, key: String) -> Result<bool, String> {
    state.pref_delete(&key).map_err(|e| e.to_string())
}

// ---- Rust AI HTTP forwarding (ureq, mirrors server/sqlitePlugin.ts forwardAiChat) ----

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatInput {
    pub provider: String,
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    pub system_prompt: Option<String>,
    pub messages: Vec<AiChatMessage>,
}

#[derive(Debug, Serialize)]
pub struct AiChatOutput {
    pub answer: String,
    pub model: String,
    pub provider: String,
}

fn ureq_send_json(
    url: &str,
    headers: &[(&str, &str)],
    body: Value,
) -> Result<Value, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(120))
        .build();
    let mut req = agent.post(url);
    for (k, v) in headers {
        req = req.set(k, v);
    }
    match req.send_json(body) {
        Ok(resp) => {
            let text = resp
                .into_string()
                .map_err(|e| format!("读取 AI 响应失败：{}", e))?;
            serde_json::from_str::<Value>(&text)
                .map_err(|e| format!("AI 响应不是合法 JSON：{}（原文：{}）", e, text))
        }
        Err(ureq::Error::Status(status, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            let msg = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| {
                    v.get("error")
                        .and_then(|e| e.get("message"))
                        .and_then(|m| m.as_str())
                        .map(|s| s.to_string())
                        .or_else(|| {
                            v.get("error")
                                .and_then(|e| e.as_str())
                                .map(|s| s.to_string())
                        })
                })
                .unwrap_or_else(|| format!("AI API 错误 ({})", status));
            Err(msg)
        }
        Err(e) => Err(format!("AI 请求失败：{}", e)),
    }
}

fn forward_ai_chat(input: AiChatInput) -> Result<AiChatOutput, String> {
    let provider = input.provider.clone();
    let api_key = input.api_key.trim().to_string();
    let base_url = input.base_url.trim().trim_end_matches('/').to_string();
    let model = input.model.trim().to_string();
    let system_prompt = input.system_prompt.unwrap_or_default();
    if api_key.is_empty() {
        return err("请先在设置页面配置 AI API Key".to_string())?;
    }
    if base_url.is_empty() || model.is_empty() {
        return err("请填写完整的 Base URL 和模型名称".to_string())?;
    }
    let messages: Vec<Value> = input
        .messages
        .iter()
        .filter(|m| !m.content.trim().is_empty())
        .map(|m| {
            json!({
                "role": if m.role == "assistant" { "assistant" } else { "user" },
                "content": m.content
            })
        })
        .collect();

    if provider == "anthropic" {
        let endpoint = if base_url.ends_with("/messages") {
            base_url.clone()
        } else if base_url.ends_with("/v1") {
            format!("{}/messages", base_url)
        } else {
            format!("{}/v1/messages", base_url)
        };
        let mut payload = json!({
            "model": model,
            "max_tokens": 1536,
            "messages": messages,
        });
        if !system_prompt.is_empty() {
            payload["system"] = json!(system_prompt);
        }
        let data = ureq_send_json(
            &endpoint,
            &[
                ("Content-Type", "application/json"),
                ("x-api-key", &api_key),
                ("anthropic-version", "2023-06-01"),
            ],
            payload,
        )?;
        let text = data
            .get("content")
            .and_then(|c| c.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("\n")
                    .trim()
                    .to_string()
            })
            .unwrap_or_default();
        if text.is_empty() {
            return err("模型返回了空内容".to_string())?;
        }
        return Ok(AiChatOutput {
            answer: text,
            model,
            provider,
        });
    }

    if provider == "gemini" {
        let root = if base_url.contains("/models") {
            base_url.clone()
        } else {
            format!("{}/models", base_url)
        };
        let endpoint = format!(
            "{}/{}:generateContent?key={}",
            root,
            urlencoding_component(&model),
            urlencoding_component(&api_key)
        );
        let contents: Vec<Value> = input
            .messages
            .iter()
            .filter(|m| !m.content.trim().is_empty())
            .map(|m| {
                json!({
                    "role": if m.role == "assistant" { "model" } else { "user" },
                    "parts": [{ "text": m.content }]
                })
            })
            .collect();
        let mut payload = json!({ "contents": contents });
        if !system_prompt.is_empty() {
            payload["systemInstruction"] = json!({ "parts": [{ "text": system_prompt }] });
        }
        let data = ureq_send_json(
            &endpoint,
            &[("Content-Type", "application/json")],
            payload,
        )?;
        let text = data
            .get("candidates")
            .and_then(|c| c.as_array())
            .and_then(|arr| arr.first())
            .and_then(|first| first.get("content"))
            .and_then(|content| content.get("parts"))
            .and_then(|parts| parts.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("\n")
                    .trim()
                    .to_string()
            })
            .unwrap_or_default();
        if text.is_empty() {
            return err("模型返回了空内容".to_string())?;
        }
        return Ok(AiChatOutput {
            answer: text,
            model,
            provider,
        });
    }

    // OpenAI-compatible
    let endpoint = if base_url.ends_with("/chat/completions") {
        base_url.clone()
    } else {
        format!("{}/chat/completions", base_url)
    };
    let mut openai_messages: Vec<Value> = Vec::new();
    if !system_prompt.is_empty() {
        openai_messages.push(json!({ "role": "system", "content": system_prompt }));
    }
    openai_messages.extend(messages);
    let payload = json!({
        "model": model,
        "messages": openai_messages,
        "temperature": 0.5,
    });
    let bearer = format!("Bearer {}", api_key);
    let data = ureq_send_json(
        &endpoint,
        &[
            ("Content-Type", "application/json"),
            ("Authorization", &bearer),
        ],
        payload,
    )?;
    let text = data
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if text.is_empty() {
        return err("模型返回了空内容".to_string())?;
    }
    Ok(AiChatOutput {
        answer: text,
        model,
        provider,
    })
}

/// Minimal percent-encoding for a single URL component (model names / API keys).
fn urlencoding_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[tauri::command]
async fn ai_chat(input: AiChatInput) -> Result<AiChatOutput, String> {
    tauri::async_runtime::spawn_blocking(move || forward_ai_chat(input))
        .await
        .map_err(|e| format!("AI 任务调度失败：{}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir: PathBuf = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db_path = dir.join("guitarx.db");
            let db_path_str = db_path.to_string_lossy().to_string();
            let db = AppDb::open(&db_path_str)
                .map_err(|e| format!("打开 SQLite 数据库失败 ({}): {}", db_path_str, e))?;
            app.manage(db);
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_status,
            ai_settings_get,
            ai_settings_save,
            ai_qa_list,
            ai_qa_insert,
            ai_qa_delete,
            ai_qa_clear,
            ai_qa_count,
            spider_runs_list,
            spider_run_save,
            spider_runs_import,
            spider_report_get,
            spider_latest_report,
            spider_runs_clear,
            pref_get,
            pref_set,
            pref_delete,
            ai_chat,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
