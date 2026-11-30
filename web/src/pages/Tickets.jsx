import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, toast, timeAgo } from "../api.js";
import { useAuth, isIT } from "../auth.jsx";
import {
  Card, StatusPill, Pill, Modal, Field, Loading, Empty, SectionTitle, label as titleCase,
} from "../components/ui.jsx";

const CATEGORIES = ["Hardware", "Software", "Network", "Access", "Onboarding", "Infrastructure", "Other"];
const PRIORITIES = ["low", "medium", "high", "critical"];
const STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"];
const TABS = [
  { id: "", label: "All" },
  { id: "open", label: "Open" },
  { id: "in_progress", label: "In progress" },
  { id: "waiting", label: "Waiting" },
  { id: "resolved", label: "Resolved" },
];

export default function Tickets() {
  const { user } = useAuth();
  const it = isIT(user);
  const [params, setParams] = useSearchParams();
  const [tickets, setTickets] = useState([]);
  const [boot, setBoot] = useState(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);

  // the URL is the filter state, so deep links survive navigation and Back
  const status = params.get("status") || "";
  const selected = params.get("id");
  const priority = params.get("priority") || "";
  const category = params.get("category") || "";

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const load = () => {
    setLoading(true);
    api(`/tickets${status ? `?status=${status}` : ""}`)
      .then((d) => setTickets(d.tickets))
      .catch((e) => toast(e.message, "error"))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [status]);

  useEffect(() => {
    api("/bootstrap").then(setBoot).catch(() => {});
  }, []);

  const openCount = tickets.filter((t) => ["open", "in_progress"].includes(t.status)).length;
  const visible = tickets.filter(
    (t) =>
      (!priority || t.priority === priority) &&
      (!category || String(t.category || "").toLowerCase() === category.toLowerCase()),
  );

  return (
    <div className="page">
      <div className="spread">
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab ${status === t.id ? "active" : ""}`}
              onClick={() => setParam("status", t.id)}
            >
              {t.label}
              {t.id === "" && !status && <span className="count">{tickets.length}</span>}
            </button>
          ))}
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
          + New {it ? "ticket" : "request"}
        </button>
      </div>

      {(priority || category) && (
        <div className="filter-bar">
          {priority && (
            <button className="filter-chip" onClick={() => setParam("priority", "")}>
              Priority: {titleCase(priority)} <b aria-hidden="true">✕</b>
            </button>
          )}
          {category && (
            <button className="filter-chip" onClick={() => setParam("category", "")}>
              Category: {titleCase(category)} <b aria-hidden="true">✕</b>
            </button>
          )}
          <span className="small faint">{visible.length} matching</span>
        </div>
      )}

      <div className={it ? "ticket-layout" : ""}>
        <Card
          title={it ? "Queue" : "My requests"}
          subtitle={
            it
              ? `${openCount} active · ordered by status then priority`
              : "Everything you have raised with the IT team"
          }
          bodyClass="flush"
        >
          {loading ? (
            <Loading label="Loading tickets" />
          ) : visible.length === 0 ? (
            <Empty title="Nothing here">No tickets in this view.</Empty>
          ) : (
            <div className="table-wrap" style={{ maxHeight: it ? "68vh" : "none" }}>
              <table>
                <thead>
                  <tr>
                    <th>Ref</th>
                    <th>Subject</th>
                    {it && <th>Requester</th>}
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Owner</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((t) => (
                    <tr
                      key={t.id}
                      className={`clickable ${String(t.id) === selected ? "selected" : ""}`}
                      onClick={() => setParam("id", String(t.id))}
                    >
                      <td className="mono">{t.ref}</td>
                      <td>
                        <span className="cell-strong">{t.subject}</span>
                        <span className="cell-sub">{t.category}{t.asset_tag ? ` · ${t.asset_tag}` : ""}</span>
                      </td>
                      {it && <td className="small">{t.requester_name}</td>}
                      <td><StatusPill value={t.priority} /></td>
                      <td><StatusPill value={t.status} /></td>
                      <td className="small muted">{t.assignee_name || "—"}</td>
                      <td className="mono">{timeAgo(t.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {it && (
          <Card title="Ticket detail" subtitle={selected ? "Full thread and controls" : "Select a ticket from the queue"}>
            {selected ? (
              <TicketDetail id={selected} boot={boot} onChanged={load} />
            ) : (
              <Empty title="No ticket selected">Choose a row to open the conversation.</Empty>
            )}
          </Card>
        )}
      </div>

      {!it && (
        <Card title="How requests are handled" subtitle="What happens after you submit">
          <div className="grid-2-even">
            <div>
              <SectionTitle>1 · Triage</SectionTitle>
              <p className="small muted">Every request gets a reference (TCK-####), a category and a priority. Critical items alert the IT queue immediately.</p>
            </div>
            <div>
              <SectionTitle>2 · Resolution</SectionTitle>
              <p className="small muted">An engineer is assigned and posts updates here. When it is fixed the ticket is resolved and linked to your device history.</p>
            </div>
          </div>
        </Card>
      )}

      <NewTicket open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} it={it} boot={boot} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function TicketDetail({ id, boot, onChanged }) {
  const [data, setData] = useState(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api(`/tickets/${id}`).then(setData).catch((e) => toast(e.message, "error"));

  useEffect(() => {
    setData(null);
    load();
  }, [id]);

  async function patch(body) {
    setBusy(true);
    try {
      await api(`/tickets/${id}`, { method: "PATCH", body });
      toast("Ticket updated", "ok");
      await load();
      onChanged?.();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function reply() {
    if (!comment.trim()) return;
    setBusy(true);
    try {
      await api(`/tickets/${id}/comments`, { method: "POST", body: { body: comment.trim() } });
      setComment("");
      await load();
      onChanged?.();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading label="Opening ticket" />;
  const { ticket, events } = data;

  return (
    <div className="stack">
      <div>
        <span className="mono">{ticket.ref}</span>
        <h3 style={{ fontSize: 15, margin: "4px 0 8px" }}>{ticket.subject}</h3>
        <div className="row">
          <StatusPill value={ticket.status} />
          <StatusPill value={ticket.priority} />
          <Pill tone="muted">{ticket.category}</Pill>
        </div>
      </div>

      <dl className="detail-grid" style={{ gridTemplateColumns: "96px 1fr" }}>
        <dt>Requester</dt><dd>{ticket.requester_name} · {ticket.requester_department}</dd>
        <dt>Asset</dt><dd>{ticket.asset_tag ? `${ticket.asset_tag} — ${ticket.asset_name}` : "Not linked"}</dd>
        <dt>Opened</dt><dd>{timeAgo(ticket.created_at)}</dd>
      </dl>

      <div className="form-row">
        <Field label="Status">
          <select value={ticket.status} disabled={busy} onChange={(e) => patch({ status: e.target.value })}>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
          </select>
        </Field>
        <Field label="Priority">
          <select value={ticket.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Assign to">
        <select value={ticket.assignee_id || ""} disabled={busy} onChange={(e) => patch({ assignee_id: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Unassigned</option>
          {boot?.users.filter((u) => u.role !== "employee").map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      </Field>

      <p className="small muted" style={{ whiteSpace: "pre-wrap" }}>{ticket.description}</p>

      <SectionTitle>Conversation</SectionTitle>
      <div className="thread">
        {events.map((e) => (
          <div key={e.id} className={`thread-item ${['comment','created'].includes(e.kind) ? '' : 'system'}`}>
            <div className="thread-meta">
              <span>{e.author_name || "System"}</span>
              <span>{timeAgo(e.created_at)}</span>
            </div>
            <p>{e.body}</p>
          </div>
        ))}
      </div>

      <div className="reply">
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Reply to the requester…" />
        <button className="btn btn-sm btn-primary" disabled={busy || !comment.trim()} onClick={reply} style={{ justifySelf: "end" }}>
          Send reply
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function NewTicket({ open, onClose, onCreated, it, boot }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ subject: "", description: "", category: "Hardware", priority: "medium", asset_id: "", requester_id: "" });
  const [myAssets, setMyAssets] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    api("/dashboard").then((d) => setMyAssets(d.my_assets || [])).catch(() => {});
  }, [open]);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api("/tickets", {
        method: "POST",
        body: {
          ...form,
          asset_id: form.asset_id ? Number(form.asset_id) : null,
          requester_id: form.requester_id ? Number(form.requester_id) : undefined,
        },
      });
      toast("Ticket submitted", "ok");
      setForm({ subject: "", description: "", category: "Hardware", priority: "medium", asset_id: "", requester_id: "" });
      onCreated();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={it ? "Raise a ticket" : "Submit a support request"}
      subtitle={it ? "Log a request on behalf of an employee." : "IT will respond in the order of priority."}
      width={600}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !form.subject || !form.description} onClick={submit}>
            {busy ? "Submitting…" : "Submit ticket"}
          </button>
        </>
      }
    >
      <Field label="Subject">
        <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Short summary of the problem" />
      </Field>
      <div className="form-row">
        <Field label="Category">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Priority">
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description">
        <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happens, when it started, what you have already tried…" />
      </Field>
      {it ? (
        <Field label="Requester">
          <select value={form.requester_id} onChange={(e) => setForm({ ...form, requester_id: e.target.value })}>
            <option value="">Me ({user.name})</option>
            {boot?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
      ) : null}
      <Field label="Related device (optional)">
        <select value={form.asset_id} onChange={(e) => setForm({ ...form, asset_id: e.target.value })}>
          <option value="">No specific device</option>
          {myAssets.map((a) => <option key={a.id} value={a.id}>{a.asset_tag} — {a.name}</option>)}
        </select>
      </Field>
      {error && <p className="small" style={{ color: "var(--red)" }}>{error}</p>}
    </Modal>
  );
}
