use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const TTL: Duration = Duration::from_secs(600);
const MAX_REQUESTS: usize = 10;
const MAX_MESSAGES: usize = 8;
const MAX_CHARS: usize = 320;
static CAPTURE: Mutex<Option<Capture>> = Mutex::new(None);

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewRequest {
    action: Action,
    agent: String,
    session: String,
    request_id: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Enable,
    Stop,
    Read,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Snippet {
    role: Role,
    text: String,
    truncated: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum Role {
    User,
    Assistant,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResponse {
    active: bool,
    remaining_ms: u64,
    snippets: Vec<Snippet>,
}

struct Capture {
    agent: String,
    session: String,
    deadline: Instant,
    requests: VecDeque<(String, Vec<Snippet>)>,
}

impl Capture {
    fn matches(&self, agent: &str, session: &str) -> bool {
        self.deadline > Instant::now() && self.agent == agent && self.session == session
    }

    fn put(&mut self, id: &str, snippets: Vec<Snippet>) {
        self.requests.retain(|(old_id, _)| old_id != id);
        if self.requests.len() >= MAX_REQUESTS {
            self.requests.pop_front();
        }
        self.requests.push_back((id.to_owned(), snippets));
    }
}

pub(crate) fn record(agent: &str, session: &str, id: &str, body: &Value) {
    let deadline = CAPTURE.lock().ok().and_then(|slot| {
        slot.as_ref()
            .filter(|capture| capture.matches(agent, session))
            .map(|capture| capture.deadline)
    });
    let Some(deadline) = deadline else { return };
    let snippets = message_snippets(body);
    if snippets.is_empty() {
        return;
    }
    if let Ok(mut slot) = CAPTURE.lock()
        && let Some(capture) = slot
            .as_mut()
            .filter(|capture| capture.deadline == deadline && capture.matches(agent, session))
    {
        capture.put(id, snippets);
    }
}

/// Withhold the whole text block on common credential syntax, before truncation.
/// Free-form messages can still contain unmarked sensitive information.
fn redact_excerpt(text: &str) -> Option<String> {
    if text.len() > 32 * 1024 {
        return None;
    }
    let lower = text.to_ascii_lowercase();
    if [
        "private key",
        "authorization",
        "cookie",
        "bearer",
        "basic ",
        "api_key",
        "api-key",
        "apikey",
        "access_key",
        "secret_key",
        "access_token",
        "refresh_token",
        "session_token",
        "password",
        "passwd",
        "credential",
        "client_secret",
        "secret=",
        "token=",
        "secret:",
        "token:",
        "sk-",
        "sk_",
        "ghp_",
        "github_pat_",
        "-----begin",
        "://",
    ]
    .iter()
    .any(|marker| lower.contains(marker))
    {
        return Some("«已脱敏»".into());
    }
    Some(crate::config_doctor::redact_secrets(text))
}

fn message_snippets(body: &Value) -> Vec<Snippet> {
    let mut found = Vec::new();
    let mut add = |role, text: &str| {
        // Leave one place for the newest user input even after many assistant turns.
        if found.len() >= MAX_MESSAGES
            || (found.len() == MAX_MESSAGES - 1
                && matches!(role, Role::Assistant)
                && !found
                    .iter()
                    .any(|snippet: &Snippet| matches!(snippet.role, Role::User)))
        {
            return;
        }
        let Some(text) = redact_excerpt(text) else {
            return;
        };
        let mut chars = text.chars();
        let text: String = chars.by_ref().take(MAX_CHARS).collect();
        if !text.trim().is_empty() && found.len() < MAX_MESSAGES {
            found.push(Snippet {
                role,
                text,
                truncated: chars.next().is_some(),
            });
        }
    };
    match body.get("input") {
        Some(Value::String(text)) => add(Role::User, text),
        Some(Value::Array(items)) => {
            for item in items.iter().rev().take(2048) {
                if !matches!(
                    item.get("type").and_then(Value::as_str),
                    None | Some("message")
                ) {
                    continue;
                }
                let role = match item.get("role").and_then(Value::as_str) {
                    Some("user") => Role::User,
                    Some("assistant") => Role::Assistant,
                    _ => continue,
                };
                match item.get("content") {
                    Some(Value::String(text)) => add(role, text),
                    Some(Value::Array(blocks)) => {
                        for block in blocks.iter().rev().take(16) {
                            if matches!(
                                block.get("type").and_then(Value::as_str),
                                Some("text" | "input_text" | "output_text")
                            ) && let Some(text) = block.get("text").and_then(Value::as_str)
                            {
                                add(role, text);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        _ => {}
    }
    found.reverse();
    found
}

pub fn control(request: PreviewRequest) -> PreviewResponse {
    let Ok(mut slot) = CAPTURE.lock() else {
        return PreviewResponse::default();
    };
    let PreviewRequest {
        action,
        agent,
        session,
        request_id,
    } = request;
    if agent.is_empty() || agent.len() > 64 || session.is_empty() || session.len() > 512 {
        return PreviewResponse::default();
    }
    if matches!(action, Action::Enable) {
        let deadline = Instant::now() + TTL;
        *slot = Some(Capture {
            agent,
            session,
            deadline,
            requests: VecDeque::new(),
        });
        tokio::spawn(async move {
            tokio::time::sleep_until(deadline.into()).await;
            if let Ok(mut slot) = CAPTURE.lock()
                && slot
                    .as_ref()
                    .is_some_and(|existing| existing.deadline == deadline)
            {
                *slot = None;
            }
        });
        return PreviewResponse {
            active: true,
            remaining_ms: TTL.as_millis() as u64,
            ..PreviewResponse::default()
        };
    }
    let Some(capture) = slot
        .as_ref()
        .filter(|capture| capture.matches(&agent, &session))
    else {
        return PreviewResponse::default();
    };
    if matches!(action, Action::Stop) {
        *slot = None;
        return PreviewResponse::default();
    }
    let snippets = request_id
        .as_deref()
        .and_then(|wanted| {
            capture
                .requests
                .iter()
                .find(|(id, _)| id == wanted)
                .map(|(_, snippets)| snippets.clone())
        })
        .unwrap_or_default();
    PreviewResponse {
        active: true,
        remaining_ms: capture
            .deadline
            .saturating_duration_since(Instant::now())
            .as_millis() as u64,
        snippets,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn excerpts_are_opt_in_session_scoped_bounded_and_discarded_on_stop() {
        let request = |action, agent: &str, session: &str, id: Option<&str>| PreviewRequest {
            action,
            agent: agent.into(),
            session: session.into(),
            request_id: id.map(str::to_owned),
        };
        let snippet = "你".repeat(321);
        let input = json!({"instructions": "private-instructions", "input": [
            {"role":"developer","content":"private-developer"},
            {"type":"function_call_output","output":"private-tool"},
            {"role":"assistant","content":"previous answer"},
            {"role":"user","content":[{"type":"input_image","image_url":"private-media"},{"type":"input_text","text":snippet}]}
        ]});
        record("codex", "session", "before", &input);
        assert!(control(request(Action::Enable, "codex", "session", None)).active);
        record("claude", "session", "other-agent", &input);
        record("codex", "other", "other-session", &input);
        record("codex", "session", "evicted", &input);
        for index in 0..MAX_REQUESTS {
            record("codex", "session", &index.to_string(), &input);
        }
        for absent in ["before", "other-agent", "other-session", "evicted"] {
            assert!(
                control(request(Action::Read, "codex", "session", Some(absent)))
                    .snippets
                    .is_empty()
            );
        }
        assert!(!control(request(Action::Read, "codex", "other", Some("0"))).active);
        let result = control(request(Action::Read, "codex", "session", Some("0")));
        assert_eq!(result.snippets.len(), 2);
        assert_eq!(result.snippets[0].text, "previous answer");
        assert_eq!(result.snippets[1].text.chars().count(), MAX_CHARS);
        assert!(result.snippets[1].truncated);
        assert!(!serde_json::to_string(&result).unwrap().contains("private-"));
        assert!(!control(request(Action::Stop, "codex", "session", None)).active);
        assert!(
            control(request(Action::Read, "codex", "session", Some("0")))
                .snippets
                .is_empty()
        );
    }

    #[test]
    fn excerpts_withhold_credential_syntax_before_truncation() {
        for text in [
            "OPENAI_API_KEY=example-value",
            "cookie: sample=synthetic",
            "https://example.invalid/?token=synthetic",
            "Authorization: Bearer example-value",
            "-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----",
        ] {
            assert_eq!(redact_excerpt(text).as_deref(), Some("«已脱敏»"));
        }
        assert_eq!(redact_excerpt(&"x".repeat(32 * 1024 + 1)), None);
        assert_eq!(
            redact_excerpt("ordinary message").as_deref(),
            Some("ordinary message")
        );
    }

    #[test]
    fn most_recent_user_input_is_kept_after_tool_output_and_assistant_messages() {
        let mut items = vec![json!({"role":"user","content":"the new question"})];
        items.extend((0..80).map(|_| json!({"type":"function_call_output","output":"private"})));
        items.extend((0..12).map(|_| json!({"role":"assistant","content":"working"})));
        let snippets = message_snippets(&json!({"input": items}));
        assert_eq!(snippets.len(), MAX_MESSAGES);
        assert_eq!(snippets[0].text, "the new question");
    }
}
