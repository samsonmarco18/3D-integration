import { useEffect, useState } from "react";
import { api, toast, timeAgo, formatDate } from "../api.js";
import { Card, Pill, Modal, Field, Loading, Empty, StatusPill } from "../components/ui.jsx";

export default function Workflows() {
  const [data, setData] = useState(null);
  const [boot, setBoot] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = () => api("/workflows").then(setData).catch((e) => toast(e.message, "error"));

  useEffect(() => {
    load();
    api("/bootstrap").then(setBoot).catch(() => {});
  }, []);

  async function toggle(workflow, task) {
    try {
      await api(`/workflows/${workflow.id}/tasks/${task.id}`, {
        method: "PATCH",
        body: { status: task.status === "done" ? "todo" : "done" },
      });
      load();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  if (!data) return <div className="page"><Loading label="Loading workflows" /></div>;

  const active = data.workflows.filter((w) => w.status !== "complete");
  const done = data.workflows.filter((w) => w.status === "complete");

  return (
    <div className="page">
      <div className="kpi-grid">
        <div className="kpi"><span className="kpi-label">Active workflows</span><strong className="kpi-value">{active.length}</strong><span className="kpi-note">Onboarding &amp; offboarding</span></div>
        <div className="kpi"><span className="kpi-label">Tasks outstanding</span><strong className="kpi-value">{active.reduce((n, w) => n + w.tasks.filter((t) => t.status !== "done").length, 0)}</strong><span className="kpi-note">Across all checklists</span></div>
        <div className="kpi"><span className="kpi-label">Overdue</span><strong className="kpi-value" style={{ color: active.some((w) => w.overdue) ? "var(--red)" : undefined }}>{active.filter((w) => w.overdue).length}</strong><span className="kpi-note">Past the due date</span></div>
        <div className="kpi"><span className="kpi-label">Completed</span><strong className="kpi-value">{done.length}</strong><span className="kpi-note">All tasks closed</span></div>
      </div>

      <div className="spread">
        <p className="small muted">Checklists are generated from templates and close automatically when every task is done.</p>
        <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>+ Start workflow</button>
      </div>

      {data.workflows.length === 0 ? (
        <Card><Empty title="No workflows yet">Start an onboarding or offboarding checklist for an employee.</Empty></Card>
      ) : (
        <div className="grid-2-even">
          {data.workflows.map((w) => {
            const total = w.tasks.length;
            const complete = w.tasks.filter((t) => t.status === "done").length;
            const pct = total ? Math.round((complete / total) * 100) : 0;
            return (
              <div className="wf-card" key={w.id}>
                <header>
                  <div>
                    <div className="row" style={{ gap: 8, marginBottom: 4 }}>
                      <Pill tone={w.kind === "onboarding" ? "info" : "warn"}>{w.kind}</Pill>
                      <StatusPill value={w.status} />
                      {w.overdue && <Pill tone="bad">Overdue</Pill>}
                    </div>
                    <strong style={{ fontSize: 14 }}>{w.employee_name}</strong>
                    <p className="small faint">{w.title} · {w.department}</p>
                  </div>
                  <span className="mono small">{complete}/{total}</span>
                </header>

                <div className="progress"><i style={{ width: `${pct}%` }} /></div>

                <div>
                  {w.tasks.map((t) => (
                    <label className={`wf-task ${t.status === "done" ? "done" : ""}`} key={t.id}>
                      <input type="checkbox" checked={t.status === "done"} onChange={() => toggle(w, t)} />
                      <span>{t.label}</span>
                    </label>
                  ))}
                </div>

                <footer className="row" style={{ justifyContent: "space-between" }}>
                  <span className="small faint">Started {timeAgo(w.started_at)}</span>
                  <span className="small faint">Due {formatDate(w.due_at)}</span>
                </footer>
              </div>
            );
          })}
        </div>
      )}

      <CreateWorkflow
        open={creating}
        boot={boot}
        templates={data.templates}
        onClose={() => setCreating(false)}
        onCreated={() => { setCreating(false); load(); }}
      />
    </div>
  );
}

function CreateWorkflow({ open, boot, templates, onClose, onCreated }) {
  const [form, setForm] = useState({ kind: "onboarding", employee_id: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) setError("");
  }, [open]);

  const tasks = form.kind === "onboarding" ? templates?.onboarding : templates?.offboarding;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start a workflow"
      subtitle="Tasks are created from the standard checklist for this process."
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            disabled={busy || !form.employee_id}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await api("/workflows", { method: "POST", body: { kind: form.kind, employee_id: Number(form.employee_id) } });
                toast("Workflow started", "ok");
                onCreated();
              } catch (e) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Starting…" : "Start workflow"}
          </button>
        </>
      }
    >
      <div className="form-row">
        <Field label="Process">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="onboarding">Onboarding</option>
            <option value="offboarding">Offboarding</option>
          </select>
        </Field>
        <Field label="Employee">
          <select value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            <option value="">Select employee…</option>
            {boot?.users.filter((u) => u.role === "employee").map((u) => (
              <option key={u.id} value={u.id}>{u.name} — {u.status}</option>
            ))}
          </select>
        </Field>
      </div>
      <p className="small faint" style={{ marginBottom: 8 }}>This creates {tasks?.length || 0} tasks:</p>
      <ol className="small muted" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
        {tasks?.map((t) => <li key={t}>{t}</li>)}
      </ol>
      {error && <p className="small" style={{ color: "var(--red)", marginTop: 10 }}>{error}</p>}
    </Modal>
  );
}
