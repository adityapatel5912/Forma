use super::{SlideApp, Ui, Value, json, run};
use craft::i18n::Word;
use craft::theme::Variant;
use craft::ui::buttons::Button;
use craft::ui::contract::{Bind, Outcome as _, Props as _, Show as _, Sizing};
use craft::ui::display::{Divider, Shade, Text};
use craft::ui::text::TextField;
use std::sync::mpsc::{self, Receiver};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AiRole {
    User,
    Director,
    System,
}

#[derive(Clone, Debug)]
pub struct AiMessage {
    pub role: AiRole,
    pub text: String,
    pub duration_ms: u32,
    pub badges: Vec<String>,
    pub can_revert: bool,
}

#[derive(Clone, Debug)]
pub struct AiAction {
    pub command: String,
    pub params: Value,
}

#[derive(Clone, Debug)]
pub struct AiReply {
    pub summary: String,
    pub actions: Vec<AiAction>,
    pub credits_used: u32,
    pub duration_ms: u32,
    pub badges: Vec<String>,
}

pub struct AiChatState {
    pub messages: Vec<AiMessage>,
    pub draft: String,
    pub endpoint: String,
    pub api_key: String,
    pub active_combo: String,
    pub surgical_mode: bool,
    pub credits: u32,
    pub show_settings: bool,
    pub pending: Option<Receiver<AiReply>>,
}

const COMBO_OPTIONS: [(&str, &str, [u8; 3], [u8; 3]); 8] = [
    ("swiss-keynote", "Swiss Keynote", [0xFA, 0xF9, 0xF6], [0xE8, 0x4D, 0x37]),
    ("obsidian-architect", "Obsidian", [0x0E, 0x0E, 0x10], [0x00, 0xE5, 0xFF]),
    ("boardroom-editorial", "Boardroom", [0xFF, 0xFF, 0xFF], [0x8A, 0x62, 0x1E]),
    ("venture-pitch", "Venture Pitch", [0x11, 0x12, 0x14], [0x63, 0x66, 0xF1]),
    ("academic-clarity", "Academic", [0xFC, 0xFC, 0xFA], [0x1D, 0x4E, 0xD8]),
    ("blueprint-spec", "Blueprint", [0xF8, 0xFA, 0xFC], [0x02, 0x84, 0xC7]),
    ("minimal-story", "Minimal Story", [0xFA, 0xFA, 0xF9], [0x27, 0x27, 0x2A]),
    ("data-warroom", "Data Warroom", [0x0B, 0x12, 0x20], [0x10, 0xB9, 0x81]),
];

impl Default for AiChatState {
    fn default() -> Self {
        Self {
            messages: Vec::new(),
            draft: String::new(),
            endpoint: "http://127.0.0.1:4173/api/ai-chat".into(),
            api_key: String::new(),
            active_combo: "swiss-keynote".into(),
            surgical_mode: false,
            credits: 25,
            show_settings: false,
            pending: None,
        }
    }
}

pub(crate) fn ai_chat(app: &mut SlideApp, ui: &mut Ui) {
    drain_reply(app);
    egui::Frame::new()
        .inner_margin(12.0)
        .show(ui, |ui| {
            render_header(app, ui);
            ui.add_space(10.0);
            render_combo_bar(app, ui);
            ui.add_space(10.0);
            render_action_feed(app, ui);
            ui.add_space(10.0);
            render_composer(app, ui);
        });
}

pub(crate) fn drain_reply(app: &mut SlideApp) {
    let reply = {
        let Some(rx) = app.ai_chat.pending.as_ref() else {
            return;
        };
        match rx.try_recv() {
            Ok(reply) => Some(reply),
            Err(mpsc::TryRecvError::Empty) => return,
            Err(mpsc::TryRecvError::Disconnected) => {
                app.ai_chat.pending = None;
                return;
            }
        }
    };
    app.ai_chat.pending = None;
    let Some(reply) = reply else { return };
    for action in reply.actions {
        run(app, &action.command, action.params);
    }
    app.ai_chat.credits = app.ai_chat.credits.saturating_sub(reply.credits_used);
    app.ai_chat.messages.push(AiMessage {
        role: AiRole::Director,
        text: reply.summary,
        duration_ms: reply.duration_ms,
        badges: reply.badges,
        can_revert: true,
    });
}

fn render_header(app: &mut SlideApp, ui: &mut Ui) {
    let t = crate::theme::Tokens::get(ui.ctx());
    egui::Frame::new()
        .fill(t.card)
        .stroke(egui::Stroke::new(1.0, t.card_border))
        .corner_radius(8.0)
        .inner_margin(10.0)
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    Text::new(Word::plain("Forma Slides AI Director")).show(ui);
                    Text::new(Word::plain("Warm Daemon · 127.0.0.1:4173"))
                        .shade(Shade::Muted)
                        .show(ui);
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let label = if app.ai_chat.show_settings { "Done" } else { "Bridge" };
                    if Button::new(Word::plain(label))
                        .variant(Variant::GHOST)
                        .show(ui)
                        .response()
                        .clicked()
                    {
                        app.ai_chat.show_settings = !app.ai_chat.show_settings;
                    }
                });
            });
            if app.ai_chat.show_settings {
                ui.add_space(8.0);
                Divider::horizontal().show(ui);
                ui.add_space(8.0);
                let ep_hint = Word::plain("Forma Slides Daemon endpoint URL");
                TextField::new(ep_hint, Bind::bound(&mut app.ai_chat.endpoint))
                    .placeholder(ep_hint)
                    .sizing(Sizing::FillWidth)
                    .show(ui);
                ui.add_space(6.0);
                let key_hint = Word::plain("API key (optional)");
                TextField::new(key_hint, Bind::bound(&mut app.ai_chat.api_key))
                    .placeholder(key_hint)
                    .sizing(Sizing::FillWidth)
                    .show(ui);
            }
        });
}

fn render_combo_bar(app: &mut SlideApp, ui: &mut Ui) {
    let t = crate::theme::Tokens::get(ui.ctx());
    let coral = egui::Color32::from_rgb(0xE8, 0x4D, 0x37);

    egui::Frame::new()
        .fill(t.card)
        .stroke(egui::Stroke::new(1.0, t.card_border))
        .corner_radius(8.0)
        .inner_margin(10.0)
        .show(ui, |ui| {
            let inner_w = ui.available_width();
            Text::new(Word::plain("4D Combo Preset")).shade(Shade::Muted).show(ui);
            ui.add_space(6.0);

            let gap = 6.0;
            let tile_w = ((inner_w - gap) / 2.0).max(96.0);
            let tile_h = 30.0;

            for pair in COMBO_OPTIONS.chunks(2) {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = gap;
                    for (id, label, bg_rgb, accent_rgb) in pair {
                        let active = app.ai_chat.active_combo == *id;
                        let (rect, resp) = ui.allocate_exact_size(
                            egui::vec2(tile_w, tile_h),
                            egui::Sense::click(),
                        );
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                        }
                        let fill = if active {
                            t.selected
                        } else if resp.hovered() {
                            t.hover
                        } else {
                            t.chrome
                        };
                        let stroke = if active {
                            egui::Stroke::new(1.5, coral)
                        } else {
                            egui::Stroke::new(1.0, t.card_border)
                        };
                        ui.painter().rect_filled(rect, egui::CornerRadius::same(6), fill);
                        ui.painter().rect_stroke(
                            rect,
                            egui::CornerRadius::same(6),
                            stroke,
                            egui::StrokeKind::Inside,
                        );
                        let c1 = egui::Color32::from_rgb(bg_rgb[0], bg_rgb[1], bg_rgb[2]);
                        let c2 = egui::Color32::from_rgb(accent_rgb[0], accent_rgb[1], accent_rgb[2]);
                        let cy = rect.center().y;
                        ui.painter().circle_filled(egui::pos2(rect.min.x + 12.0, cy), 4.5, c1);
                        ui.painter().circle_stroke(
                            egui::pos2(rect.min.x + 12.0, cy),
                            4.5,
                            egui::Stroke::new(0.75, t.border),
                        );
                        ui.painter().circle_filled(egui::pos2(rect.min.x + 21.0, cy), 4.5, c2);
                        ui.painter().text(
                            egui::pos2(rect.min.x + 31.0, cy),
                            egui::Align2::LEFT_CENTER,
                            *label,
                            egui::FontId::proportional(11.5),
                            t.text,
                        );

                        if resp.clicked() {
                            app.ai_chat.active_combo = (*id).to_string();
                            let is_dark = *id == "obsidian-architect"
                                || *id == "venture-pitch"
                                || *id == "data-warroom";
                            run(app, "view.dark", json!({ "on": is_dark }));
                            submit_prompt(app, format!("Apply {label} combo preset"));
                        }
                    }
                });
                ui.add_space(4.0);
            }
        });
}

fn render_action_feed(app: &mut SlideApp, ui: &mut Ui) {
    let t = crate::theme::Tokens::get(ui.ctx());
    let coral = egui::Color32::from_rgb(0xE8, 0x4D, 0x37);
    let avail = (ui.available_height() - 134.0).max(130.0);
    let mut trigger_prompt: Option<String> = None;
    let mut trigger_undo = false;

    egui::ScrollArea::vertical().max_height(avail).stick_to_bottom(true).show(ui, |ui| {
        if app.ai_chat.messages.is_empty() && app.ai_chat.pending.is_none() {
            egui::Frame::new()
                .fill(t.card)
                .stroke(egui::Stroke::new(1.0, t.card_border))
                .corner_radius(8.0)
                .inner_margin(10.0)
                .show(ui, |ui| {
                    let row_w = ui.available_width();
                    Text::new(Word::plain("Quick-Start Actions")).shade(Shade::Muted).show(ui);
                    ui.add_space(6.0);
                    for starter in [
                        "Add a 3-card KPI metric slide",
                        "Add a two-column comparison slide",
                        "Apply fade transition to this slide",
                    ] {
                        let (rect, resp) = ui.allocate_exact_size(
                            egui::vec2(row_w, 34.0),
                            egui::Sense::click(),
                        );
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                        }
                        let fill = if resp.hovered() { t.hover } else { t.chrome };
                        ui.painter().rect_filled(rect, egui::CornerRadius::same(8), fill);
                        ui.painter().rect_stroke(
                            rect,
                            egui::CornerRadius::same(8),
                            egui::Stroke::new(1.0, t.card_border),
                            egui::StrokeKind::Inside,
                        );
                        ui.painter().circle_filled(
                            egui::pos2(rect.min.x + 14.0, rect.center().y),
                            3.0,
                            coral,
                        );
                        ui.painter().text(
                            egui::pos2(rect.min.x + 25.0, rect.center().y),
                            egui::Align2::LEFT_CENTER,
                            starter,
                            egui::FontId::proportional(12.0),
                            t.text,
                        );
                        if resp.clicked() {
                            trigger_prompt = Some(starter.to_string());
                        }
                        ui.add_space(5.0);
                    }
                });
            return;
        }

        let total = app.ai_chat.messages.len();
        for (idx, msg) in app.ai_chat.messages.iter().enumerate() {
            match msg.role {
                AiRole::User => {
                    // Hairline user prompt header with 2px #E84D37 coral left bar (no bubbles)
                    ui.horizontal(|ui| {
                        let (rect, _) = ui.allocate_exact_size(egui::vec2(2.5, 18.0), egui::Sense::hover());
                        ui.painter().rect_filled(rect, 1.0, coral);
                        ui.add_space(6.0);
                        Text::new(msg.text.clone()).show(ui);
                    });
                }
                AiRole::Director | AiRole::System => {
                    // Structured Execution Card
                    let emerald = egui::Color32::from_rgb(0x16, 0xA3, 0x4A);
                    egui::Frame::new()
                        .fill(t.card)
                        .stroke(egui::Stroke::new(1.0, t.card_border))
                        .corner_radius(8.0)
                        .inner_margin(10.0)
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.horizontal(|ui| {
                                ui.colored_label(emerald, format!("[✓] {}ms", msg.duration_ms));
                                for badge in &msg.badges {
                                    ui.label(badge);
                                }
                                if idx + 1 == total && msg.can_revert {
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if Button::new(Word::plain("Revert"))
                                            .variant(Variant::GHOST)
                                            .show(ui)
                                            .response()
                                            .clicked()
                                        {
                                            trigger_undo = true;
                                        }
                                    });
                                }
                            });
                            ui.add_space(4.0);
                            Text::new(msg.text.clone()).show(ui);
                        });
                }
            }
            ui.add_space(8.0);
        }

        if app.ai_chat.pending.is_some() {
            Text::new(Word::plain("Planning → Solving Shapes → Linting → Building Motion…"))
                .shade(Shade::Muted)
                .show(ui);
        }
    });

    if trigger_undo {
        run(app, "edit.undo", json!({}));
    }
    if let Some(p) = trigger_prompt {
        submit_prompt(app, p);
    }
}

fn render_composer(app: &mut SlideApp, ui: &mut Ui) {
    let t = crate::theme::Tokens::get(ui.ctx());
    egui::Frame::new()
        .fill(t.card)
        .stroke(egui::Stroke::new(1.0, t.card_border))
        .corner_radius(8.0)
        .inner_margin(10.0)
        .show(ui, |ui| {
            let hint = Word::plain("Direct slides, diagrams, or Morph…");
            let field = TextField::new(hint, Bind::bound(&mut app.ai_chat.draft))
                .placeholder(hint)
                .sizing(Sizing::FillWidth)
                .show(ui);
            let enter_pressed = field.submitted;
            let busy = app.ai_chat.pending.is_some();
            let can_send = !busy && !app.ai_chat.draft.trim().is_empty();
            ui.add_space(8.0);
            ui.horizontal(|ui| {
                let mode_label = if app.ai_chat.surgical_mode { "Surgical" } else { "Create" };
                if Button::new(Word::plain(mode_label))
                    .variant(Variant::GHOST)
                    .show(ui)
                    .response()
                    .clicked()
                {
                    app.ai_chat.surgical_mode = !app.ai_chat.surgical_mode;
                }
                if !app.ai_chat.messages.is_empty()
                    && Button::new(Word::plain("Clear"))
                        .variant(Variant::GHOST)
                        .enabled(!busy)
                        .show(ui)
                        .response()
                        .clicked()
                {
                    app.ai_chat.messages.clear();
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if Button::new(Word::plain(if busy { "Running…" } else { "✦ Direct" }))
                        .variant(Variant::PRIMARY)
                        .enabled(can_send)
                        .show(ui)
                        .response()
                        .clicked()
                        || (can_send && enter_pressed)
                    {
                        let prompt = std::mem::take(&mut app.ai_chat.draft);
                        submit_prompt(app, prompt);
                    }
                });
            });
        });
}

fn submit_prompt(app: &mut SlideApp, prompt: String) {
    let trimmed = prompt.trim().to_string();
    if trimmed.is_empty() || app.ai_chat.pending.is_some() {
        return;
    }
    app.ai_chat.messages.push(AiMessage {
        role: AiRole::User,
        text: trimmed.clone(),
        duration_ms: 0,
        badges: Vec::new(),
        can_revert: false,
    });
    let payload = build_request_payload(app, &trimmed);
    let endpoint = app.ai_chat.endpoint.clone();
    let (tx, rx) = mpsc::channel();
    app.ai_chat.pending = Some(rx);
    spawn_ai_worker(trimmed, payload, endpoint, tx);
}

fn build_request_payload(app: &SlideApp, prompt: &str) -> String {
    let (slide_index, slide_count, title) = app
        .session
        .active()
        .map(|st| (st.selection.slide, st.doc.slides.len(), st.title().to_string()))
        .unwrap_or((0, 0, "Untitled".into()));
    json!({
        "prompt": prompt,
        "slideIndex": slide_index,
        "slideCount": slide_count,
        "title": title,
        "comboId": app.ai_chat.active_combo,
        "mode": if app.ai_chat.surgical_mode { "surgical" } else { "create" },
        "apiKey": app.ai_chat.api_key
    })
    .to_string()
}

#[cfg(not(target_arch = "wasm32"))]
fn spawn_ai_worker(prompt: String, payload: String, endpoint: String, tx: mpsc::Sender<AiReply>) {
    std::thread::spawn(move || {
        let t0 = std::time::Instant::now();
        let mut reply = call_remote_endpoint(&endpoint, &payload).unwrap_or_else(|| local_fallback_plan(&prompt));
        if reply.duration_ms == 0 {
            reply.duration_ms = u32::try_from(t0.elapsed().as_millis()).unwrap_or(12).max(1);
        }
        let _ = tx.send(reply);
    });
}

#[cfg(target_arch = "wasm32")]
fn spawn_ai_worker(prompt: String, _payload: String, _endpoint: String, tx: mpsc::Sender<AiReply>) {
    let _ = tx.send(local_fallback_plan(&prompt));
}

#[cfg(not(target_arch = "wasm32"))]
fn call_remote_endpoint(endpoint: &str, payload: &str) -> Option<AiReply> {
    let trimmed = endpoint.trim();
    if let Some(host_and_path) = trimmed.strip_prefix("http://") {
        return post_plain_http(host_and_path, payload);
    }
    None
}

#[cfg(not(target_arch = "wasm32"))]
fn post_plain_http(host_and_path: &str, payload: &str) -> Option<AiReply> {
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::time::Duration;

    let (host_port, path) = match host_and_path.split_once('/') {
        Some((hp, p)) => (hp, format!("/{p}")),
        None => (host_and_path, "/".to_string()),
    };
    let mut stream = TcpStream::connect(host_port).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let req = format!(
        "POST {path} HTTP/1.1\r\nHost: {host_port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw).ok()?;
    let (_, body) = raw.split_once("\r\n\r\n")?;
    let val: Value = serde_json::from_str(body.trim()).ok()?;
    parse_reply_json(&val)
}

fn parse_reply_json(val: &Value) -> Option<AiReply> {
    let summary = val.get("summary").and_then(Value::as_str)?.to_string();
    let actions = val
        .get("actions")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let command = item.get("command").and_then(Value::as_str)?.to_string();
                    let params = item.get("params").cloned().unwrap_or_else(|| json!({}));
                    Some(AiAction { command, params })
                })
                .collect()
        })
        .unwrap_or_default();
    let credits_used = val.get("creditsUsed").and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok()).unwrap_or(1);
    Some(AiReply {
        summary,
        actions,
        credits_used,
        duration_ms: 0,
        badges: vec!["Daemon".into()],
    })
}

fn local_fallback_plan(prompt: &str) -> AiReply {
    let lower = prompt.to_lowercase();
    if lower.contains("kpi") || lower.contains("metric") {
        return plan_kpi_slide();
    }
    if lower.contains("two-column") || lower.contains("two column") || lower.contains("compare") {
        return plan_two_column_slide();
    }
    if lower.contains("dark") || lower.contains("obsidian") {
        return AiReply {
            summary: "Switched workspace to Obsidian Studio dark tokens.".into(),
            actions: vec![AiAction { command: "view.dark".into(), params: json!({"on": true}) }],
            credits_used: 1,
            duration_ms: 4,
            badges: vec!["Combo".into()],
        };
    }
    if lower.contains("fade") || lower.contains("transition") {
        return AiReply {
            summary: "Applied Fade transition to the active slide.".into(),
            actions: vec![AiAction { command: "slide.transition".into(), params: json!({"kind": "fade"}) }],
            credits_used: 1,
            duration_ms: 3,
            badges: vec!["Motion".into()],
        };
    }
    AiReply {
        summary: format!("Processed: \"{prompt}\". (Start `forma serve` for full 1-turn QuickJS + Morph execution.)"),
        actions: vec![
            AiAction { command: "slide.new".into(), params: json!({"layout": "titleAndContent"}) },
            AiAction {
                command: "shape.insert".into(),
                params: json!({
                    "preset": "roundRect",
                    "rect": [64, 64, 832, 80],
                    "text": prompt
                }),
            },
        ],
        credits_used: 1,
        duration_ms: 8,
        badges: vec!["Local".into()],
    }
}

fn plan_kpi_slide() -> AiReply {
    AiReply {
        summary: "Inserted a 3-card KPI metric slide.".into(),
        actions: vec![
            AiAction { command: "slide.new".into(), params: json!({"layout": "titleOnly"}) },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "rect", "rect": [50, 36, 860, 56], "text": "Key Performance Metrics"}),
            },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "roundRect", "rect": [50, 140, 266, 300], "text": "ARR\n$4.2M\n+38% YoY"}),
            },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "roundRect", "rect": [346, 140, 266, 300], "text": "Net Retention\n124%\n+6 pts"}),
            },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "roundRect", "rect": [642, 140, 266, 300], "text": "Payback\n7.4 mo\n-2.1 mo"}),
            },
        ],
        credits_used: 1,
        duration_ms: 12,
        badges: vec!["KPI".into()],
    }
}

fn plan_two_column_slide() -> AiReply {
    AiReply {
        summary: "Inserted a Two-Column comparison slide.".into(),
        actions: vec![
            AiAction { command: "slide.new".into(), params: json!({"layout": "titleOnly"}) },
            AiAction { command: "shape.insert".into(), params: json!({"preset": "rect", "rect": [50, 36, 860, 56], "text": "Strategic Comparison"}) },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "roundRect", "rect": [50, 140, 415, 320], "text": "Current State\n• Manual formatting\n• High review latency"}),
            },
            AiAction {
                command: "shape.insert".into(),
                params: json!({"preset": "roundRect", "rect": [495, 140, 415, 320], "text": "With Forma Slides v0.2\n• 4D Combo presets\n• Glued shapes + Morph"}),
            },
        ],
        credits_used: 1,
        duration_ms: 11,
        badges: vec!["2-Col".into()],
    }
}
