import { useState } from "react";
import { ArrowRight, BookOpen, ImageIcon, PencilLine, Sparkles } from "lucide-react";
import { Button } from "./components/ui/button";
import { FutureImages, PhotoFile } from "./photos";
import type { Connection, Scenario } from "./types";

const draftKey = "studio-first-task";
const initial = { mode: "create" as Scenario, notes: "", original: "", request: "", photoRequest: "" };
const modes = [
  { id: "create", icon: Sparkles, title: "Есть сведения о товаре" },
  { id: "improve", icon: PencilLine, title: "Есть готовое описание" },
  { id: "photo", icon: ImageIcon, title: "Есть фото товара" },
] as const;
const actionNames: Record<Scenario, string> = {
  create: "Создать карточку", improve: "Улучшить описание", photo: "Проанализировать фото",
};

function readDraft(): typeof initial {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
    if (saved && modes.some(mode => mode.id === saved.mode)) {
      return {
        mode: saved.mode,
        notes: typeof saved.notes === "string" ? saved.notes : "",
        original: typeof saved.original === "string" ? saved.original : "",
        request: typeof saved.request === "string" ? saved.request : "",
        photoRequest: typeof saved.photoRequest === "string" ? saved.photoRequest : "",
      };
    }
  } catch { /* The form also works when local storage is unavailable. */ }
  return initial;
}

export type StartRequest = {
  mode: Scenario;
  notes: string;
  original: string;
  text: string;
  file: File | null;
  run: boolean;
};

export function Starter({ connection, busy, demo, connect, openDemo, begin }: {
  connection: Connection;
  busy: boolean;
  demo: boolean;
  connect: () => void;
  openDemo: () => void;
  begin: (request: StartRequest) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(readDraft);
  const [file, setFile] = useState<File | null>(null);
  const { mode, notes, original, request, photoRequest } = draft;
  const valid = mode === "create" ? Boolean(notes.trim()) : mode === "improve" ? Boolean(original.trim() && request.trim()) : Boolean(file);

  function update(update: Partial<typeof initial>) {
    const next = { ...draft, ...update };
    setDraft(next);
    try { localStorage.setItem(draftKey, JSON.stringify(next)); } catch { /* Continue with the in-memory draft. */ }
  }

  async function submit(run: boolean) {
    if (!valid || busy) return;
    if (run && !connection.ready) {
      connect();
      return;
    }
    const saved = await begin({
      mode, notes: mode === "create" ? notes : "", original: mode === "improve" ? original : "",
      text: mode === "photo" ? photoRequest : mode === "improve" ? request : "",
      file: mode === "photo" ? file : null, run,
    });
    if (saved) {
      try { localStorage.removeItem(draftKey); } catch { /* The item may be unavailable. */ }
    }
  }

  return <main className="start">
    <div className="start-intro">
      <h1>Подготовьте карточку товара</h1>
      <p>Что у вас уже есть?</p>
    </div>
    <div className="start-options" role="group" aria-label="Исходные данные">
      {modes.map(({ id, icon: Icon, title }) => <button key={id} type="button" aria-pressed={id === mode} disabled={busy} onClick={() => update({ mode: id })}>
        <span><Icon /></span>{title}
      </button>)}
    </div>
    <form className="start-form" onSubmit={event => { event.preventDefault(); void submit(true); }}>
      {mode === "create" && <label className="field start-field">Что вы знаете о товаре?
        <textarea value={notes} onChange={event => update({ notes: event.target.value })} maxLength={6000} rows={5} disabled={busy}
          placeholder="Например, Logitech M185. Беспроводная мышь, USB-приёмник, питание от батарейки AA." />
      </label>}
      {mode === "improve" && <>
        <label className="field start-field">Текущее описание<textarea value={original} onChange={event => update({ original: event.target.value })}
          maxLength={8000} rows={5} disabled={busy} placeholder="Вставьте описание товара" /></label>
        <label className="field start-field">Что изменить?<textarea value={request} onChange={event => update({ request: event.target.value })}
          maxLength={4000} rows={2} disabled={busy} placeholder="Например, сократить текст и уточнить, как подключается мышь" /></label>
      </>}
      {mode === "photo" && <>
        <div className="start-upload">
          <div><h2>Исходное фото</h2><p className="field-note">{file?.name ?? "JPEG, PNG или WebP · до 10 МБ"}</p></div>
          <PhotoFile label={file ? "Заменить фото" : "Загрузить фото"} disabled={busy} pick={setFile} />
        </div>
        <label className="field start-field">Что проверить на фото? <small>По желанию</small>
          <textarea value={photoRequest} onChange={event => update({ photoRequest: event.target.value })} maxLength={4000}
            rows={2} disabled={busy} placeholder="Например, подходит ли фото для первого кадра карточки?" /></label>
      </>}
      <div className="start-actions">
        <Button type="submit" variant="primary" disabled={!valid || busy}>{busy ? "Сохраняем…" : actionNames[mode]} <ArrowRight /></Button>
        {!connection.ready && <Button onClick={connect} disabled={busy}>Подключить ключ ProxyAPI</Button>}
        <Button variant="ghost" disabled={!valid || busy} onClick={() => void submit(false)}>Сохранить без {mode === "photo" ? "анализа" : "генерации"}</Button>
      </div>
      {!connection.ready && <p className="field-note">Ключ нужен для запросов к ассистенту. Черновик можно сохранить и продолжить позже.</p>}
      {mode === "photo" && <FutureImages />}
    </form>
    {demo && <Button variant="ghost" className="start-demo" disabled={busy} onClick={openDemo}><BookOpen /> Посмотреть пример</Button>}
  </main>;
}
