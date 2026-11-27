"use client";

import Editor from "@monaco-editor/react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type User = { id: string; email: string };
type Project = { id: string; name: string };
type ProjectFile = { id: string; path: string; content: string; updatedAt: string };
type Message = { role: "user" | "assistant"; content: string };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [register, setRegister] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [activeFile, setActiveFile] = useState<ProjectFile | null>(null);
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [aiStatus, setAiStatus] = useState<{ configured: boolean; provider: string; model: string | null }>({
    configured: false,
    provider: "openai",
    model: null,
  });
  const endRef = useRef<HTMLDivElement>(null);
  const editVersion = useRef(0);
  const pendingSaves = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const selectedProjectId = useRef<string | null>(project?.id ?? null);
  selectedProjectId.current = project?.id ?? null;

  const refreshProjects = useCallback(async () => {
    const result = await api<Project[]>("/projects");
    setProjects(result);
    if (!project && result.length) setProject(result[0]);
  }, [project]);

  useEffect(() => {
    api<User>("/auth/me", { method: "POST" })
      .then((authenticatedUser) => {
        setUser(authenticatedUser);
        return api<Project[]>("/projects");
      })
      .then((result) => {
        setProjects(result);
        if (result.length) setProject(result[0]);
      })
      .catch((cause: Error) => {
        if (!["Authentication required", "Invalid session", "Session expired"].includes(cause.message)) {
          setError(cause.message);
        }
      });
  }, []);

  useEffect(() => {
    api<{ configured: boolean; provider: string; model: string | null }>("/ai/status")
      .then(setAiStatus)
      .catch(() => setAiStatus({ configured: false, provider: "openai", model: null }));
  }, []);

  useEffect(() => {
    if (!user || !project) return;
    let active = true;
    editVersion.current += 1;
    setFiles([]);
    setActiveFile(null);
    setContent("");
    setDirty(false);
    api<ProjectFile[]>(`/projects/${project.id}/files`)
      .then((result) => {
        if (!active) return;
        setFiles(result);
        setActiveFile(result[0] ?? null);
        setContent(result[0]?.content ?? "");
        editVersion.current += 1;
        setDirty(false);
        setMessages([]);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [user, project]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const language = useMemo(() => {
    const extension = activeFile?.path.split(".").pop()?.toLowerCase();
    const map: Record<string, string> = {
      ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
      json: "json", md: "markdown", css: "css", html: "html", py: "python",
    };
    return extension ? map[extension] ?? "plaintext" : "plaintext";
  }, [activeFile]);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const result = await api<{ user: User }>(`/auth/${register ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setUser(result.user);
      const currentProjects = await api<Project[]>("/projects");
      setProjects(currentProjects);
      setProject(currentProjects[0] ?? null);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function createProject() {
    const name = window.prompt("Project name");
    if (!name?.trim()) return;
    if (!(await flushDraft())) return;
    setError("");
    try {
      const created = await api<Project>("/projects", { method: "POST", body: JSON.stringify({ name }) });
      setProjects((current) => [created, ...current]);
      setProject(created);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function createFile() {
    if (!project) return;
    const path = window.prompt("New file path (for example src/index.ts)");
    if (!path?.trim()) return;
    if (!(await flushDraft())) return;
    setError("");
    try {
      const saved = await api<Pick<ProjectFile, "id" | "path" | "updatedAt">>(`/projects/${project.id}/files`, {
        method: "PUT",
        body: JSON.stringify({ path, content: "" }),
      });
      const created: ProjectFile = { ...saved, content: "" };
      setFiles((current) => [...current.filter((file) => file.path !== saved.path), created].sort((a, b) => a.path.localeCompare(b.path)));
      editVersion.current += 1;
      setActiveFile(created);
      setContent("");
      setDirty(false);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function saveFile() {
    if (!project || !activeFile) return;
    const projectId = project.id;
    const path = activeFile.path;
    const snapshot = content;
    const version = editVersion.current;
    setError("");
    try {
      await persistFile(projectId, path, snapshot);
      if (selectedProjectId.current !== projectId) return;
      setFiles((current) => current.map((file) => file.path === path ? { ...file, content: snapshot } : file));
      if (editVersion.current === version) setDirty(false);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  const persistFile = useCallback(async (projectId: string, path: string, fileContent: string): Promise<void> => {
    const save = saveQueue.current.catch(() => undefined).then(async () => {
      await api(`/projects/${projectId}/files`, {
        method: "PUT",
        body: JSON.stringify({ path, content: fileContent }),
      });
    });
    saveQueue.current = save;
    pendingSaves.current += 1;
    setSaving(true);
    try {
      await save;
    } finally {
      pendingSaves.current -= 1;
      setSaving(pendingSaves.current > 0);
    }
  }, []);

  async function flushDraft(): Promise<boolean> {
    if (!dirty || !project || !activeFile) return true;
    const projectId = project.id;
    const path = activeFile.path;
    const snapshot = content;
    const version = editVersion.current;
    try {
      await persistFile(projectId, path, snapshot);
      if (selectedProjectId.current !== projectId) return false;
      setFiles((current) => current.map((file) => file.path === path ? { ...file, content: snapshot } : file));
      if (editVersion.current !== version) {
        setError("Newer edits are still being saved. Try again in a moment.");
        return false;
      }
      setDirty(false);
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    }
  }

  async function selectFile(file: ProjectFile) {
    if (!(await flushDraft())) return;
    editVersion.current += 1;
    setActiveFile(file);
    setContent(file.content);
    setDirty(false);
  }

  useEffect(() => {
    if (!dirty || !project || !activeFile) return;
    const projectId = project.id;
    const path = activeFile.path;
    const snapshot = content;
    const version = editVersion.current;
    const timer = window.setTimeout(() => {
      persistFile(projectId, path, snapshot)
        .then(() => {
          if (selectedProjectId.current !== projectId) return;
          setFiles((current) => current.map((file) => file.path === path ? { ...file, content: snapshot } : file));
          if (editVersion.current === version) setDirty(false);
        })
        .catch((cause: Error) => setError(cause.message))
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activeFile, content, dirty, persistFile, project]);

  useEffect(() => {
    function saveOnShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveFile();
      }
    }
    window.addEventListener("keydown", saveOnShortcut);
    return () => window.removeEventListener("keydown", saveOnShortcut);
  });

  async function sendPrompt(event: FormEvent) {
    event.preventDefault();
    if (!project || !prompt.trim() || streaming) return;
    const userMessage = prompt.trim();
    setPrompt("");
    setError("");
    setMessages((current) => [...current, { role: "user", content: userMessage }, { role: "assistant", content: "" }]);
    setStreaming(true);
    try {
      const response = await fetch(`${API}/api/ai/stream`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, message: userMessage }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message ?? `AI request failed (${response.status})`);
      }
      if (!response.body) throw new Error("Streaming is unavailable in this browser");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          const line = event.split("\n").find((part) => part.startsWith("data: "));
          if (!line) continue;
          const data = JSON.parse(line.slice(6)) as { token?: string; error?: string };
          if (data.error) throw new Error(data.error);
          if (!data.token) continue;
          setMessages((current) => {
            const updated = [...current];
            const last = updated[updated.length - 1];
            updated[updated.length - 1] = { ...last, content: last.content + data.token };
            return updated;
          });
        }
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setStreaming(false);
    }
  }

  async function signOut() {
    if (!(await flushDraft())) return;
    try {
      await api("/auth/logout", { method: "POST" });
      setUser(null);
      setProject(null);
      setProjects([]);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  if (!user) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={authenticate}>
          <div className="brand-mark">F</div>
          <p className="eyebrow">YOUR AI DEVELOPMENT WORKSPACE</p>
          <h1>{register ? "Create your workspace" : "Welcome back"}</h1>
          <p className="muted">Build and refine software with your own AI provider.</p>
          <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input type="password" autoComplete={register ? "new-password" : "current-password"} minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          {error && <p className="error">{error}</p>}
          <button className="primary full" type="submit">{register ? "Create account" : "Sign in"}</button>
          <button className="text-button full" type="button" onClick={() => setRegister(!register)}>
            {register ? "Already have an account? Sign in" : "New to Forge? Create an account"}
          </button>
          <p className="fine-print">Passwords must be at least 12 characters. Sessions use secure, HTTP-only cookies.</p>
        </form>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark small">F</div><span>forge</span><span className="workspace-label">WORKSPACE</span></div>
        <div className="project-select">
          <select aria-label="Select project" value={project?.id ?? ""} onChange={async (event) => {
            const selected = projects.find((item) => item.id === event.target.value) ?? null;
            if (await flushDraft()) setProject(selected);
          }}>
            <option value="" disabled>Select a project</option>
            {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <button className="icon-button" onClick={createProject} title="Create project" aria-label="Create project">+</button>
        </div>
        <div className="user-area"><span className="status-dot" /><a className="text-button" href="/dashboard">Dashboard</a>{user.email}<button className="text-button" onClick={signOut}>Sign out</button></div>
      </header>
      {error && <div className="global-error" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {!project ? (
        <section className="empty-state"><div className="empty-icon">⌘</div><h1>Your next idea starts here.</h1><p>Create a project to open a secure editor and chat with your configured AI provider.</p><button className="primary" onClick={createProject}>Create a project <span>→</span></button></section>
      ) : (
        <section className="workspace">
          <aside className="explorer">
            <div className="panel-heading"><span>EXPLORER</span><div className="explorer-actions"><button className="icon-button subtle" onClick={() => void refreshProjects().catch((cause: Error) => setError(cause.message))} aria-label="Refresh projects">↻</button><button className="icon-button subtle" onClick={() => void createFile()} aria-label="Create file">+</button></div></div>
            <div className="tree-root"><span className="chevron">⌄</span>{project.name}</div>
            <div className="file-list">{files.map((file) => (
              <button className={`file-item ${activeFile?.path === file.path ? "selected" : ""}`} key={file.id} onClick={() => void selectFile(file)}>
                <span className="file-icon">{file.path.endsWith(".md") ? "M" : "◇"}</span>{file.path}
              </button>
            ))}</div>
            <div className="explorer-footer"><span className="status-dot" />Synced with secure storage</div>
          </aside>
          <section className="editor-area">
            <div className="tabbar">
              {activeFile && <div className="editor-tab"><span className="file-icon">M</span>{activeFile.path}{dirty && <span className="dirty-dot">●</span>}</div>}
              <div className="editor-actions"><span>{saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved"}</span><button className="primary compact" disabled={!dirty || saving} onClick={() => void saveFile()}>Save <kbd>⌘ S</kbd></button></div>
            </div>
            {activeFile ? <Editor height="100%" theme="vs-dark" language={language} value={content} onChange={(value) => { editVersion.current += 1; setContent(value ?? ""); setDirty(true); }} options={{ fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: "on", padding: { top: 18 }, automaticLayout: true }} /> : <div className="editor-empty">No files in this project.</div>}
          </section>
          <aside className="assistant-panel">
            <div className="assistant-heading"><div><div className="assistant-orb">✳</div><div><h2>AI Assistant</h2><p>Context-aware coding partner</p></div></div><span className="live-tag">LIVE</span></div>
            <div className="context-chip"><span>◈</span> {project.name} <span className="context-subtitle">· {files.length} file{files.length === 1 ? "" : "s"}</span></div>
            <div className="chat-body">
              {messages.length === 0 ? <div className="chat-welcome"><div className="welcome-sparkle">✳</div><h3>What are we building?</h3><p>Ask for an explanation, a refactor, or ideas to move your project forward.</p><div className="suggestions"><button onClick={() => setPrompt("Explain the current project structure")}>Explain this project <span>↗</span></button><button onClick={() => setPrompt("Review the current files and suggest improvements")}>Suggest improvements <span>↗</span></button></div></div> : messages.map((message, index) => (
                <article className={`message ${message.role}`} key={index}><div className="message-label">{message.role === "user" ? "YOU" : "✳ FORGE AI"}</div><div className="message-content">{message.content || (streaming && index === messages.length - 1 ? <span className="typing">Thinking<span>.</span><span>.</span><span>.</span></span> : "")}</div></article>
              ))}
              <div ref={endRef} />
            </div>
            <form className="prompt-box" onSubmit={sendPrompt}>
              <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask anything about your code…" rows={3} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <div className="prompt-footer"><span><kbd>↵</kbd> to send · <kbd>⇧ ↵</kbd> for new line</span><button className="send-button" type="submit" disabled={!prompt.trim() || streaming} aria-label="Send message">↑</button></div>
            </form>
            <div className="provider-note">
              <span className={`status-dot ${aiStatus.configured ? "" : "status-dot-unconfigured"}`} />
              {aiStatus.configured
                ? `${aiStatus.provider} · ${aiStatus.model ?? "configured model"}`
                : "AI provider not configured"}
            </div>
          </aside>
        </section>
      )}
    </main>
  );
}
