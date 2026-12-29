use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Thread-safe SQLite store. `Connection` is not Sync, so it lives behind a Mutex.
pub struct AppDb {
    conn: Mutex<Connection>,
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub provider: String,
    pub api_key: String,
    pub base_url: String,
    pub model: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiQaRecord {
    pub id: String,
    pub lesson_id: String,
    pub lesson_title: String,
    pub question: String,
    pub answer: String,
    pub provider: String,
    pub model: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiQaInsertInput {
    pub id: Option<String>,
    pub lesson_id: String,
    pub lesson_title: String,
    pub question: String,
    pub answer: String,
    pub provider: String,
    pub model: String,
    pub created_at: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpiderImportItem {
    pub record: Value,
    pub report: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpiderRunsList {
    pub runs: Vec<Value>,
    pub report_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpiderLatest {
    pub record: Value,
    pub report: Option<Value>,
}

fn get_str<'a>(obj: &'a Value, key: &str) -> &'a str {
    obj.get(key).and_then(|v| v.as_str()).unwrap_or("")
}
fn get_i64(obj: &Value, key: &str, default: i64) -> i64 {
    obj.get(key)
        .and_then(|v| {
            v.as_i64()
                .or_else(|| v.as_f64().map(|f| f.round() as i64))
        })
        .unwrap_or(default)
}
fn get_f64(obj: &Value, key: &str, default: f64) -> f64 {
    obj.get(key)
        .and_then(|v| v.as_f64().or_else(|| v.as_i64().map(|i| i as f64)))
        .unwrap_or(default)
}
fn get_bool_int(obj: &Value, key: &str) -> i64 {
    match obj.get(key) {
        Some(Value::Bool(b)) => {
            if *b {
                1
            } else {
                0
            }
        }
        Some(v) if v.as_i64().unwrap_or(0) != 0 => 1,
        _ => 0,
    }
}

const SPIDER_COLUMNS: &str = "id, evaluated_at, date_key, pattern, start_fret, subdivision, string_scope, full_neck, mode, bpm, actual_bpm, score, grade, buzz_count, bleed_count, muted_count, wrong_count, clean_note_rate, total_notes, record_json, report_json";

fn spider_record_params(record: &Value, report: &Option<Value>) -> rusqlite::Result<Vec<rusqlite::types::Value>> {
    let actual_bpm: Option<i64> = record
        .get("actualBpm")
        .and_then(|v| if v.is_null() { None } else { v.as_i64().or_else(|| v.as_f64().map(|f| f.round() as i64)) });
    let report_json: Option<String> = report
        .as_ref()
        .filter(|r| !r.is_null())
        .map(|r| serde_json::to_string(r))
        .transpose()
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    Ok(vec![
        rusqlite::types::Value::Text(get_str(record, "id").to_string()),
        rusqlite::types::Value::Integer(get_i64(record, "evaluatedAt", 0)),
        rusqlite::types::Value::Text(get_str(record, "dateKey").to_string()),
        rusqlite::types::Value::Text(get_str(record, "pattern").to_string()),
        rusqlite::types::Value::Integer(get_i64(record, "startFret", 0)),
        rusqlite::types::Value::Text(get_str(record, "subdivision").to_string()),
        rusqlite::types::Value::Text(get_str(record, "stringScope").to_string()),
        rusqlite::types::Value::Integer(get_bool_int(record, "fullNeck")),
        rusqlite::types::Value::Text(get_str(record, "mode").to_string()),
        rusqlite::types::Value::Integer(get_i64(record, "bpm", 0)),
        actual_bpm
            .map(rusqlite::types::Value::Integer)
            .unwrap_or(rusqlite::types::Value::Null),
        rusqlite::types::Value::Integer(get_i64(record, "score", 0)),
        rusqlite::types::Value::Text(get_str(record, "grade").to_string()),
        rusqlite::types::Value::Integer(get_i64(record, "buzzCount", 0)),
        rusqlite::types::Value::Integer(get_i64(record, "bleedCount", 0)),
        rusqlite::types::Value::Integer(get_i64(record, "mutedCount", 0)),
        rusqlite::types::Value::Integer(get_i64(record, "wrongCount", 0)),
        rusqlite::types::Value::Real(get_f64(record, "cleanNoteRate", 1.0)),
        rusqlite::types::Value::Integer(get_i64(record, "totalNotes", 0)),
        rusqlite::types::Value::Text(serde_json::to_string(record).unwrap_or_else(|_| "{}".into())),
        report_json
            .map(rusqlite::types::Value::Text)
            .unwrap_or(rusqlite::types::Value::Null),
    ])
}

impl AppDb {
    pub fn open(db_path: &str) -> rusqlite::Result<Self> {
        let conn = Connection::open(db_path)?;
        let db = AppDb {
            conn: Mutex::new(conn),
            db_path: db_path.to_string(),
        };
        db.init()?;
        Ok(db)
    }

    #[allow(dead_code)] // used by #[cfg(test)] in-memory tests
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = AppDb {
            conn: Mutex::new(conn),
            db_path: ":memory:".to_string(),
        };
        db.init()?;
        Ok(db)
    }

    fn init(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS ai_settings (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              provider TEXT NOT NULL,
              api_key TEXT NOT NULL,
              base_url TEXT NOT NULL,
              model TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_qa (
              id TEXT PRIMARY KEY,
              lesson_id TEXT NOT NULL,
              lesson_title TEXT NOT NULL,
              question TEXT NOT NULL,
              answer TEXT NOT NULL,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_ai_qa_lesson_created ON ai_qa (lesson_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_ai_qa_created ON ai_qa (created_at DESC);
            CREATE TABLE IF NOT EXISTS spider_runs (
              id TEXT PRIMARY KEY,
              evaluated_at INTEGER NOT NULL,
              date_key TEXT NOT NULL,
              pattern TEXT NOT NULL,
              start_fret INTEGER NOT NULL,
              subdivision TEXT NOT NULL,
              string_scope TEXT NOT NULL,
              full_neck INTEGER NOT NULL DEFAULT 0,
              mode TEXT NOT NULL,
              bpm INTEGER NOT NULL,
              actual_bpm INTEGER,
              score INTEGER NOT NULL,
              grade TEXT NOT NULL,
              buzz_count INTEGER NOT NULL DEFAULT 0,
              bleed_count INTEGER NOT NULL DEFAULT 0,
              muted_count INTEGER NOT NULL DEFAULT 0,
              wrong_count INTEGER NOT NULL DEFAULT 0,
              clean_note_rate REAL NOT NULL DEFAULT 1.0,
              total_notes INTEGER NOT NULL DEFAULT 0,
              record_json TEXT NOT NULL,
              report_json TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_spider_runs_eval_at ON spider_runs (evaluated_at DESC);
            CREATE TABLE IF NOT EXISTS app_prefs (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            );
            ",
        )?;
        Ok(())
    }

    // ---- AI settings ----
    pub fn get_settings(&self) -> rusqlite::Result<Option<AiSettings>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let row = conn
            .query_row(
                "SELECT provider, api_key, base_url, model, updated_at FROM ai_settings WHERE id = 1",
                [],
                |r| {
                    Ok(AiSettings {
                        provider: r.get(0)?,
                        api_key: r.get(1)?,
                        base_url: r.get(2)?,
                        model: r.get(3)?,
                        updated_at: r.get(4)?,
                    })
                },
            )
            .optional()?;
        Ok(row)
    }

    pub fn save_settings(&self, input: &AiSettings) -> rusqlite::Result<AiSettings> {
        let updated_at = if input.updated_at > 0 {
            input.updated_at
        } else {
            now_ms()
        };
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT INTO ai_settings (id, provider, api_key, base_url, model, updated_at)
             VALUES (1, ?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
               provider = excluded.provider,
               api_key = excluded.api_key,
               base_url = excluded.base_url,
               model = excluded.model,
               updated_at = excluded.updated_at",
            params![input.provider, input.api_key, input.base_url, input.model, updated_at],
        )?;
        Ok(AiSettings {
            provider: input.provider.clone(),
            api_key: input.api_key.clone(),
            base_url: input.base_url.clone(),
            model: input.model.clone(),
            updated_at,
        })
    }

    // ---- AI QA ----
    pub fn insert_qa(&self, input: &AiQaInsertInput) -> rusqlite::Result<AiQaRecord> {
        let id = input
            .id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("qa_{}_{}", now_ms(), rand_suffix()));
        let created_at = input.created_at.unwrap_or_else(now_ms);
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT INTO ai_qa (id, lesson_id, lesson_title, question, answer, provider, model, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                input.lesson_id,
                input.lesson_title,
                input.question,
                input.answer,
                input.provider,
                input.model,
                created_at
            ],
        )?;
        Ok(AiQaRecord {
            id,
            lesson_id: input.lesson_id.clone(),
            lesson_title: input.lesson_title.clone(),
            question: input.question.clone(),
            answer: input.answer.clone(),
            provider: input.provider.clone(),
            model: input.model.clone(),
            created_at,
        })
    }

    pub fn list_qa(
        &self,
        lesson_id: Option<&str>,
        query: Option<&str>,
        limit: Option<i64>,
    ) -> rusqlite::Result<Vec<AiQaRecord>> {
        let limit = limit.unwrap_or(100).clamp(1, 500);
        let lesson = lesson_id.map(str::trim).filter(|s| !s.is_empty());
        let q = query.map(str::trim).filter(|s| !s.is_empty());
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut items = Vec::new();
        if let (Some(lid), Some(qv)) = (lesson, q) {
            let pattern = format!("%{}%", qv);
            let mut stmt = conn.prepare(
                "SELECT id, lesson_id, lesson_title, question, answer, provider, model, created_at
                 FROM ai_qa
                 WHERE lesson_id = ?1 AND (question LIKE ?2 OR answer LIKE ?2 OR lesson_title LIKE ?2)
                 ORDER BY created_at DESC LIMIT ?3",
            )?;
            let rows = stmt.query_map(params![lid, pattern, limit], row_to_qa)?;
            for r in rows {
                items.push(r?);
            }
        } else if let Some(lid) = lesson {
            let mut stmt = conn.prepare(
                "SELECT id, lesson_id, lesson_title, question, answer, provider, model, created_at
                 FROM ai_qa WHERE lesson_id = ?1 ORDER BY created_at DESC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![lid, limit], row_to_qa)?;
            for r in rows {
                items.push(r?);
            }
        } else if let Some(qv) = q {
            let pattern = format!("%{}%", qv);
            let mut stmt = conn.prepare(
                "SELECT id, lesson_id, lesson_title, question, answer, provider, model, created_at
                 FROM ai_qa
                 WHERE (question LIKE ?1 OR answer LIKE ?1 OR lesson_title LIKE ?1)
                 ORDER BY created_at DESC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![pattern, limit], row_to_qa)?;
            for r in rows {
                items.push(r?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, lesson_id, lesson_title, question, answer, provider, model, created_at
                 FROM ai_qa ORDER BY created_at DESC LIMIT ?1",
            )?;
            let rows = stmt.query_map(params![limit], row_to_qa)?;
            for r in rows {
                items.push(r?);
            }
        }
        Ok(items)
    }

    pub fn delete_qa(&self, id: &str) -> rusqlite::Result<bool> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let n = conn.execute("DELETE FROM ai_qa WHERE id = ?1", params![id])?;
        Ok(n > 0)
    }

    pub fn clear_qa(&self, lesson_id: Option<&str>) -> rusqlite::Result<i64> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let lesson = lesson_id.map(str::trim).filter(|s| !s.is_empty());
        let n = if let Some(lid) = lesson {
            conn.execute("DELETE FROM ai_qa WHERE lesson_id = ?1", params![lid])?
        } else {
            conn.execute("DELETE FROM ai_qa", [])?
        };
        Ok(n as i64)
    }

    pub fn count_qa(&self, lesson_id: Option<&str>) -> rusqlite::Result<i64> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let lesson = lesson_id.map(str::trim).filter(|s| !s.is_empty());
        let n: i64 = if let Some(lid) = lesson {
            conn.query_row(
                "SELECT COUNT(*) FROM ai_qa WHERE lesson_id = ?1",
                params![lid],
                |r| r.get(0),
            )?
        } else {
            conn.query_row("SELECT COUNT(*) FROM ai_qa", [], |r| r.get(0))?
        };
        Ok(n)
    }

    // ---- Spider runs ----
    pub fn save_spider_run(&self, record: &Value, report: &Option<Value>) -> rusqlite::Result<()> {
        let p = spider_record_params(record, report)?;
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            &format!(
                "INSERT OR REPLACE INTO spider_runs ({}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
                SPIDER_COLUMNS
            ),
            rusqlite::params_from_iter(p.iter()),
        )?;
        Ok(())
    }

    /// Insert ignoring duplicates. Returns number of rows actually inserted.
    pub fn import_spider_runs(&self, items: &[SpiderImportItem]) -> rusqlite::Result<i64> {
        let mut conn = self.conn.lock().expect("db mutex poisoned");
        let tx = conn.transaction()?;
        let mut inserted: i64 = 0;
        {
            let mut stmt = tx.prepare(&format!(
                "INSERT OR IGNORE INTO spider_runs ({}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
                SPIDER_COLUMNS
            ))?;
            for item in items {
                if get_str(&item.record, "id").is_empty() {
                    continue;
                }
                let p = spider_record_params(&item.record, &item.report)?;
                let n = stmt.execute(rusqlite::params_from_iter(p.iter()))?;
                inserted += n as i64;
            }
        }
        tx.commit()?;
        Ok(inserted)
    }

    pub fn list_spider_runs(&self, limit: Option<i64>) -> rusqlite::Result<SpiderRunsList> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let limit_sql = match limit {
            Some(l) if l > 0 => format!(" LIMIT {}", l),
            _ => String::new(),
        };
        let sql = format!(
            "SELECT record_json, report_json IS NOT NULL FROM spider_runs ORDER BY evaluated_at ASC, id ASC{}",
            limit_sql
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], |r| {
            let record_json: String = r.get(0)?;
            let has_report: bool = r.get(1)?;
            Ok((record_json, has_report))
        })?;
        let mut runs = Vec::new();
        let mut report_ids = Vec::new();
        for row in rows {
            let (record_json, has_report) = row?;
            if let Ok(v) = serde_json::from_str::<Value>(&record_json) {
                if has_report {
                    if let Some(id) = v.get("id").and_then(|x| x.as_str()) {
                        report_ids.push(id.to_string());
                    }
                }
                runs.push(v);
            }
        }
        Ok(SpiderRunsList { runs, report_ids })
    }

    pub fn get_spider_report(&self, run_id: &str) -> rusqlite::Result<Option<Value>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let report_json: Option<Option<String>> = conn
            .query_row(
                "SELECT report_json FROM spider_runs WHERE id = ?1",
                params![run_id],
                |r| r.get(0),
            )
            .optional()?;
        match report_json {
            Some(Some(s)) => Ok(serde_json::from_str::<Value>(&s).ok()),
            _ => Ok(None),
        }
    }

    pub fn latest_spider_report(&self) -> rusqlite::Result<Option<SpiderLatest>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        // Prefer the newest row that actually carries a full report.
        let preferred = conn
            .query_row(
                "SELECT record_json, report_json FROM spider_runs WHERE report_json IS NOT NULL ORDER BY evaluated_at DESC, id DESC LIMIT 1",
                [],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .optional()?;
        if let Some((record_json, report_json)) = preferred {
            return Ok(Some(SpiderLatest {
                record: serde_json::from_str(&record_json).unwrap_or(json!({})),
                report: report_json
                    .and_then(|s| serde_json::from_str::<Value>(&s).ok()),
            }));
        }
        let fallback = conn
            .query_row(
                "SELECT record_json, report_json FROM spider_runs ORDER BY evaluated_at DESC, id DESC LIMIT 1",
                [],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .optional()?;
        Ok(fallback.map(|(record_json, report_json)| SpiderLatest {
            record: serde_json::from_str(&record_json).unwrap_or(json!({})),
            report: report_json.and_then(|s| serde_json::from_str::<Value>(&s).ok()),
        }))
    }

    pub fn clear_spider_runs(&self) -> rusqlite::Result<i64> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let n = conn.execute("DELETE FROM spider_runs", [])?;
        Ok(n as i64)
    }

    pub fn count_spider_runs(&self) -> rusqlite::Result<i64> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM spider_runs", [], |r| r.get(0))?;
        Ok(n)
    }

    // ---- Prefs ----
    pub fn pref_get(&self, key: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let v: Option<String> = conn
            .query_row(
                "SELECT value FROM app_prefs WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        Ok(v)
    }

    pub fn pref_set(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT INTO app_prefs (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, now_ms()],
        )?;
        Ok(())
    }

    pub fn pref_delete(&self, key: &str) -> rusqlite::Result<bool> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let n = conn.execute("DELETE FROM app_prefs WHERE key = ?1", params![key])?;
        Ok(n > 0)
    }
}

fn row_to_qa(r: &rusqlite::Row<'_>) -> rusqlite::Result<AiQaRecord> {
    Ok(AiQaRecord {
        id: r.get(0)?,
        lesson_id: r.get(1)?,
        lesson_title: r.get(2)?,
        question: r.get(3)?,
        answer: r.get(4)?,
        provider: r.get(5)?,
        model: r.get(6)?,
        created_at: r.get(7)?,
    })
}

fn rand_suffix() -> String {
    // Cheap uniqueness without pulling in a rand dependency: timestamp nanos + pid.
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{:x}", (nanos ^ ((std::process::id() as u128) << 32)) & 0xffffffffffff)
        .chars()
        .take(8)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_record(id: &str, evaluated_at: i64) -> Value {
        json!({
            "id": id,
            "evaluatedAt": evaluated_at,
            "dateKey": "2026-12-28",
            "pattern": "1234-up",
            "startFret": 5,
            "subdivision": "quarter",
            "stringScope": "all",
            "fullNeck": true,
            "mode": "follow",
            "bpm": 72,
            "actualBpm": 71,
            "score": 88,
            "grade": "A",
            "buzzCount": 1,
            "bleedCount": 2,
            "mutedCount": 0,
            "wrongCount": 0,
            "cleanNoteRate": 0.92,
            "totalNotes": 24,
            "stringScores": [{"stringIdx":0,"score":90,"buzzCount":1,"bleedCount":0}],
            "fingerStats": [{"finger":"1指","hitRate":1.0,"relDb":0.5,"buzzCount":0}],
            "weakestCrossing": null
        })
    }

    fn sample_report(score: i64) -> Value {
        json!({
            "kind": "spider",
            "overallScore": score,
            "grade": "A",
            "bpm": 72,
            "mode": "follow",
            "totalNotes": 24,
            "correctNotes": 23,
            "wrongPitchNotes": 0,
            "mutedNotes": 0,
            "missedNotes": 1,
            "actualBpm": 71,
            "weakBars": [],
            "dimensions": [],
            "rows": [{"idx":0,"midi":40,"cents":3}],
            "fingerStats": [],
            "metrics": {"kind":"spider","buzzCount":1},
            "coaching": ["贴紧品丝"],
            "evaluatedAt": 1700000000000_i64
        })
    }

    #[test]
    fn settings_save_and_read() {
        let db = AppDb::open_in_memory().unwrap();
        assert!(db.get_settings().unwrap().is_none());
        let saved = db
            .save_settings(&AiSettings {
                provider: "deepseek".into(),
                api_key: "sk-test".into(),
                base_url: "https://api.deepseek.com/v1".into(),
                model: "deepseek-chat".into(),
                updated_at: 1700000000000,
            })
            .unwrap();
        assert_eq!(saved.updated_at, 1700000000000);
        let loaded = db.get_settings().unwrap().unwrap();
        assert_eq!(loaded.provider, "deepseek");
        assert_eq!(loaded.api_key, "sk-test");
        // upsert replaces, still one row
        db.save_settings(&AiSettings {
            provider: "openai".into(),
            api_key: "sk-2".into(),
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            updated_at: 1700000001000,
        })
        .unwrap();
        assert_eq!(db.get_settings().unwrap().unwrap().provider, "openai");
    }

    #[test]
    fn qa_crud_and_search() {
        let db = AppDb::open_in_memory().unwrap();
        let a = db
            .insert_qa(&AiQaInsertInput {
                id: Some("qa_a".into()),
                lesson_id: "spider-1".into(),
                lesson_title: "爬格子".into(),
                question: "为什么小指按不响？".into(),
                answer: "指尖立起贴品丝".into(),
                provider: "deepseek".into(),
                model: "deepseek-chat".into(),
                created_at: Some(1000),
            })
            .unwrap();
        db.insert_qa(&AiQaInsertInput {
            id: Some("qa_b".into()),
            lesson_id: "chord-1".into(),
            lesson_title: "C和弦".into(),
            question: "换和弦慢？".into(),
            answer: "先练空中预备".into(),
            provider: "openai".into(),
            model: "gpt-4o-mini".into(),
            created_at: Some(2000),
        })
        .unwrap();
        assert_eq!(a.id, "qa_a");
        assert_eq!(db.count_qa(None).unwrap(), 2);
        assert_eq!(db.count_qa(Some("spider-1")).unwrap(), 1);
        let all = db.list_qa(None, None, None).unwrap();
        assert_eq!(all[0].id, "qa_b"); // DESC by created_at
        let searched = db.list_qa(None, Some("指尖"), None).unwrap();
        assert_eq!(searched.len(), 1);
        assert_eq!(searched[0].id, "qa_a");
        assert!(db.delete_qa("qa_a").unwrap());
        assert!(!db.delete_qa("qa_a").unwrap());
        assert_eq!(db.clear_qa(None).unwrap(), 1);
        assert_eq!(db.count_qa(None).unwrap(), 0);
    }

    #[test]
    fn spider_runs_full_report_roundtrip_and_order() {
        let db = AppDb::open_in_memory().unwrap();
        let newer = sample_record("sp_new", 2000);
        let older = sample_record("sp_old", 1000);
        db.save_spider_run(&newer, &Some(sample_report(88))).unwrap();
        db.save_spider_run(&older, &Some(sample_report(80))).unwrap();
        // record without report
        let bare = sample_record("sp_bare", 3000);
        db.save_spider_run(&bare, &None).unwrap();

        assert_eq!(db.count_spider_runs().unwrap(), 3);
        let list = db.list_spider_runs(None).unwrap();
        let ids: Vec<&str> = list
            .runs
            .iter()
            .map(|r| r["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, vec!["sp_old", "sp_new", "sp_bare"]); // ASC evaluated_at
        assert_eq!(list.report_ids.len(), 2);
        assert!(list.report_ids.iter().any(|x| x == "sp_new"));

        // full report round-trip, no 30-row localStorage pruning involved
        let report = db.get_spider_report("sp_new").unwrap().unwrap();
        assert_eq!(report, sample_report(88));
        assert!(db.get_spider_report("sp_bare").unwrap().is_none());
        assert!(db.get_spider_report("missing").unwrap().is_none());

        // latest prefers newest row *with* a report (sp_new), not bare sp_bare
        let latest = db.latest_spider_report().unwrap().unwrap();
        assert_eq!(latest.record["id"], "sp_new");
        assert_eq!(latest.report.unwrap(), sample_report(88));

        // INSERT OR REPLACE overwrites existing id
        let mut replaced = sample_record("sp_old", 1000);
        replaced["score"] = json!(55);
        db.save_spider_run(&replaced, &Some(sample_report(55))).unwrap();
        assert_eq!(db.count_spider_runs().unwrap(), 3);
        assert_eq!(db.get_spider_report("sp_old").unwrap().unwrap()["overallScore"], 55);

        // import: INSERT OR IGNORE skips duplicates, inserts new ones
        let inserted = db
            .import_spider_runs(&[
                SpiderImportItem {
                    record: sample_record("sp_old", 1000),
                    report: Some(sample_report(1)),
                },
                SpiderImportItem {
                    record: sample_record("sp_imp", 4000),
                    report: Some(sample_report(77)),
                },
            ])
            .unwrap();
        assert_eq!(inserted, 1);
        assert_eq!(db.count_spider_runs().unwrap(), 4);
        assert_eq!(
            db.get_spider_report("sp_old").unwrap().unwrap()["overallScore"],
            55
        );

        assert_eq!(db.clear_spider_runs().unwrap(), 4);
        assert_eq!(db.count_spider_runs().unwrap(), 0);
        assert!(db.latest_spider_report().unwrap().is_none());
    }

    #[test]
    fn prefs_crud() {
        let db = AppDb::open_in_memory().unwrap();
        assert!(db.pref_get("k1").unwrap().is_none());
        db.pref_set("k1", "v1").unwrap();
        assert_eq!(db.pref_get("k1").unwrap().unwrap(), "v1");
        db.pref_set("k1", "v2").unwrap();
        assert_eq!(db.pref_get("k1").unwrap().unwrap(), "v2");
        assert!(db.pref_delete("k1").unwrap());
        assert!(!db.pref_delete("k1").unwrap());
    }
}
