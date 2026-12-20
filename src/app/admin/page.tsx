"use client";

import { useEffect, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import styles from "./admin.module.css";

type ContentKind = "artwork" | "journal";
type ContentStatus = "draft" | "published" | "archived";

type FormState = {
  id?: string;
  kind: ContentKind;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  category: string;
  medium: string;
  dimensions: string;
  tags: string[];
  image_path: string | null;
  image_alt: string;
  featured: boolean;
  status: ContentStatus;
  published_at: string | null;
};

type AdminRow = FormState & {
  id: string;
  created_at: string;
  updated_at: string;
};

type TextField = "slug" | "image_alt" | "category" | "medium" | "dimensions";

const categories = [
  { value: "landscapes", label: "Landscapes" },
  { value: "mountains-forests", label: "Mountains & Forests" },
  { value: "water-reflections", label: "Water & Reflections" },
  { value: "creative-explorations", label: "Creative Explorations" },
];

function blank(kind: ContentKind): FormState {
  return {
    kind,
    title: "",
    slug: "",
    excerpt: "",
    body: "",
    category: kind === "artwork" ? "landscapes" : "",
    medium: "",
    dimensions: "",
    tags: [],
    image_path: null,
    image_alt: "",
    featured: false,
    status: "draft",
    published_at: null,
  };
}

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function makeClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  try {
    return createClient(url, key);
  } catch {
    return null;
  }
}

export default function AdminPage() {
  const [db] = useState<SupabaseClient | null>(makeClient);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rows, setRows] = useState<AdminRow[]>([]);
  const [kind, setKind] = useState<ContentKind>("artwork");
  const [form, setForm] = useState<FormState>(() => blank("artwork"));
  const [tagsText, setTagsText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!db) {
      setError("Set a valid Supabase URL and publishable key in .env.local, then restart the app.");
      setReady(true);
      return;
    }

    let active = true;
    void db.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setReady(true);
      }
    });

    const { data } = db.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession);
        setReady(true);
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [db]);

  const userId = session?.user.id;

  useEffect(() => {
    let active = true;
    setAdmin(null);
    setRows([]);
    setForm(blank("artwork"));
    setKind("artwork");
    setTagsText("");

    if (!db || !userId) return;
    const client = db;

    async function verifyAccess() {
      try {
        const { data: access, error: accessError } = await client.rpc("bb_is_admin");
        if (accessError) throw accessError;
        if (!active) return;

        setAdmin(access === true);
        if (access !== true) return;

        const { data, error: readError } = await client
          .from("bb_content")
          .select("*")
          .order("updated_at", { ascending: false });
        if (readError) throw readError;
        if (active) setRows((data ?? []) as AdminRow[]);
      } catch (caught) {
        if (active) {
          setAdmin(false);
          setError(errorMessage(caught));
        }
      }
    }

    void verifyAccess();
    return () => {
      active = false;
    };
  }, [db, userId]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;

    setBusy(true);
    setError("");
    try {
      const { error: signInError } = await db.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      setPassword("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (!db) return;
    setError("");
    setMessage("");
    const { error: signOutError } = await db.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  function edit(row: AdminRow) {
    setForm(row);
    setTagsText(row.tags.join(", "));
    setError("");
    setMessage("");
  }

  function reset(nextKind: ContentKind = kind) {
    setKind(nextKind);
    setForm(blank(nextKind));
    setTagsText("");
    setError("");
    setMessage("");
  }

  function setField<K extends keyof FormState>(name: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function upload(file?: File) {
    if (!file || !db) return;
    setError("");
    setMessage("");

    const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    if (!extensions[file.type] || file.size > 6 * 1024 * 1024) {
      setError("Choose a JPG, PNG or WebP no larger than 6 MB.");
      return;
    }

    setBusy(true);
    try {
      const path = `${form.kind}/${crypto.randomUUID()}.${extensions[file.type]}`;
      const { error: uploadError } = await db.storage
        .from("bb-media")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      setField("image_path", path);
      setMessage("Image uploaded. Save the entry to attach it.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function save(status: ContentStatus) {
    if (!db) return;
    setError("");
    setMessage("");

    const slug = form.slug.trim() || slugify(form.title);
    if (!form.title.trim() || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      setError("Enter a title and a valid URL slug using lowercase letters, numbers and hyphens.");
      return;
    }
    if (status === "published" && (!form.body.trim() || (form.kind === "artwork" && (!form.image_path || !form.image_alt.trim())))) {
      setError("Publishing requires the full story. Artwork also requires an image and alternative text.");
      return;
    }

    setBusy(true);
    try {
      const payload = {
        kind: form.kind,
        title: form.title.trim(),
        slug,
        excerpt: form.excerpt.trim(),
        body: form.body.trim(),
        category: form.category,
        medium: form.medium.trim(),
        dimensions: form.dimensions.trim(),
        tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean),
        image_path: form.image_path,
        image_alt: form.image_alt.trim(),
        featured: form.featured,
        status,
        published_at: status === "published" ? form.published_at ?? new Date().toISOString() : form.published_at,
        updated_at: new Date().toISOString(),
      };

      const request = form.id
        ? db.from("bb_content").update(payload).eq("id", form.id)
        : db.from("bb_content").insert(payload);
      const { data, error: saveError } = await request.select().single();
      if (saveError) throw saveError;

      const saved = data as AdminRow;
      setRows((current) => [saved, ...current.filter((row) => row.id !== saved.id)]);
      setForm(saved);
      setTagsText(saved.tags.join(", "));
      setMessage(status === "published" ? "Published to the website." : status === "archived" ? "Archived." : "Draft saved.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const messages = (
    <>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {message && <p role="status" className={styles.success}>{message}</p>}
    </>
  );
  const preview = form.image_path && db
    ? db.storage.from("bb-media").getPublicUrl(form.image_path).data.publicUrl
    : null;
  const input = (name: TextField, label: string) => (
    <label>
      {label}
      <input value={form[name]} onChange={(event) => setField(name, event.target.value)} disabled={busy} />
    </label>
  );

  if (!ready) return <div className={styles.shell}><p>Loading curator dashboard…</p></div>;

  if (!session) {
    return (
      <div className={styles.shell}>
        <section className={styles.login}>
          <p className={styles.brand}>Belle&apos;s Brush</p>
          <h1>Curator sign in</h1>
          <form onSubmit={login}>
            <label>Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button type="submit" disabled={busy || !db} className={styles.primary}>Sign in</button>
          </form>
          {messages}
        </section>
      </div>
    );
  }

  if (admin !== true) {
    return (
      <div className={styles.shell}>
        <section className={styles.login}>
          <h1>{admin === null ? "Checking access…" : "Access restricted"}</h1>
          {admin === false && <p>Your account has not been granted curator access.</p>}
          {messages}
          <button type="button" onClick={logout}>Sign out</button>
        </section>
      </div>
    );
  }

  const visibleRows = rows.filter((row) => row.kind === kind);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div><p className={styles.brand}>Belle&apos;s Brush</p><h1>Curator dashboard</h1></div>
        <button type="button" disabled={busy} onClick={logout}>Sign out</button>
      </header>

      <nav className={styles.tabs} aria-label="Content types">
        {(["artwork", "journal"] as const).map((contentKind) => (
          <button
            type="button"
            key={contentKind}
            disabled={busy}
            className={kind === contentKind ? styles.primary : undefined}
            onClick={() => reset(contentKind)}
          >
            {contentKind === "artwork" ? "Gallery" : "The Journey"}
          </button>
        ))}
      </nav>

      <div className={styles.workspace}>
        <aside className={styles.panel}>
          <div className={styles.heading}>
            <h2>{kind === "artwork" ? "Paintings" : "Journal entries"}</h2>
            <button type="button" disabled={busy} onClick={() => reset()}>+ New</button>
          </div>
          {visibleRows.length === 0 && <p>No entries yet.</p>}
          {visibleRows.map((row) => (
            <button
              type="button"
              key={row.id}
              disabled={busy}
              aria-pressed={form.id === row.id}
              className={styles.entry}
              onClick={() => edit(row)}
            >
              <strong>{row.title}</strong><span>{row.status}</span>
            </button>
          ))}
        </aside>

        <section className={styles.panel}>
          <h2>{form.id ? "Edit entry" : kind === "artwork" ? "Add painting" : "Add journal entry"}</h2>
          {messages}
          <fieldset disabled={busy}>
            <label>
              Title
              <input
                value={form.title}
                required
                onChange={(event) => setForm((current) => ({
                  ...current,
                  title: event.target.value,
                  slug: current.id ? current.slug : slugify(event.target.value),
                }))}
              />
            </label>
            {input("slug", "URL slug")}
            <label>Cover image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void upload(event.target.files?.[0])} /></label>
            {preview && <img className={styles.preview} src={preview} alt={form.image_alt || "Uploaded image preview"} />}
            {input("image_alt", "Image alternative text")}

            {kind === "artwork" && (
              <div className={styles.grid}>
                <label>
                  Category
                  <select value={form.category} onChange={(event) => setField("category", event.target.value)}>
                    {categories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
                  </select>
                </label>
                {input("medium", "Medium")}
                {input("dimensions", "Dimensions")}
              </div>
            )}

            <label>Short description<textarea rows={3} value={form.excerpt} onChange={(event) => setField("excerpt", event.target.value)} /></label>
            <label>
              {kind === "artwork" ? "Story behind the painting" : "Full article"}
              <textarea rows={12} value={form.body} onChange={(event) => setField("body", event.target.value)} />
            </label>
            {kind === "journal" && <label>Topics (comma separated)<input value={tagsText} onChange={(event) => setTagsText(event.target.value)} /></label>}
            <label className={styles.check}>
              <input type="checkbox" checked={form.featured} onChange={(event) => setField("featured", event.target.checked)} />
              Feature this entry
            </label>
          </fieldset>

          <div className={styles.actions}>
            <button type="button" disabled={busy} onClick={() => void save("draft")}>Save as draft</button>
            {form.id && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Archive this entry? It will no longer appear on the public website.")) void save("archived");
                }}
              >
                Archive
              </button>
            )}
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void save("published")}>
              {busy ? "Working…" : "Publish"}
            </button>
          </div>
          <p className={styles.note}>Publishing makes this entry visible on the public website immediately.</p>
        </section>
      </div>
    </div>
  );
}
