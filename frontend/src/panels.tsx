import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, PencilLine, Sparkles } from "lucide-react";
import { Button } from "./components/ui/button";
import { factText, parseFacts } from "./preview";
import { categories, type Connection, type Product, type Scenario, type Source } from "./types";

function savedDraft(product: Product): { source: Source; facts: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(`studio-source-${product.id}`) || "null");
    if (saved?.baseline === JSON.stringify(product.source) && saved.source && typeof saved.facts === "string") {
      return { source: saved.source, facts: saved.facts };
    }
  } catch { /* Continue with the saved product. */ }
  return { source: product.source, facts: factText(product.source.facts) };
}

export function SourcePanel({ product, lock, onSave, onDirty, onError }: {
  product: Product; lock: boolean; onSave: (source: Source) => Promise<boolean>;
  onDirty: (changed: boolean) => void; onError: (message: string) => void;
}) {
  const [values, setValues] = useState(() => savedDraft(product));
  const [baseline, setBaseline] = useState(() => JSON.stringify(product.source));
  const [advanced, setAdvanced] = useState(Boolean(values.source.original));
  const { source: draft, facts } = values;
  const changed = JSON.stringify(draft) !== baseline || facts !== factText(draft.facts);

  useEffect(() => {
    onDirty(changed);
    try {
      const storageKey = `studio-source-${product.id}`;
      if (changed) localStorage.setItem(storageKey, JSON.stringify({ ...values, baseline }));
      else localStorage.removeItem(storageKey);
    } catch { /* Continue with the in-memory draft. */ }
  }, [product.id, values, baseline, changed, onDirty]);

  function update(field: keyof Omit<Source, "facts">, value: string) {
    setValues(current => ({ ...current, source: { ...current.source, [field]: value } }));
  }

  async function save() {
    try {
      const next = { ...draft, name: draft.name.trim() || "Новый товар", facts: parseFacts(facts) };
      if (await onSave(next)) {
        setValues({ source: next, facts: factText(next.facts) });
        setBaseline(JSON.stringify(next));
      }
    } catch (error) {
      onError((error as Error).message);
    }
  }

  return <>
    <div className="panel-title"><span className="panel-icon"><PencilLine /></span><h2>Сведения о товаре</h2></div>
    <form className="input-section source-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="field">Рабочее название<input placeholder="Например, беспроводная мышь" maxLength={140} value={draft.name} onChange={event => update("name", event.target.value)} /></label>
      <label className="field">Известные сведения<textarea placeholder="Напишите, что точно знаете о товаре" maxLength={6000} rows={4} value={draft.notes} onChange={event => update("notes", event.target.value)} /></label>
      <button type="button" className="disclose" aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}><ChevronDown className={advanced ? "rotated" : ""} /> Исходный текст и параметры</button>
      {advanced && <div className="advanced-fields">
        <label className="field">Исходное описание<textarea maxLength={8000} rows={4} value={draft.original} onChange={event => update("original", event.target.value)} placeholder="Вставьте текст для улучшения" /></label>
        <label className="field">Подтверждённые характеристики<textarea rows={3} value={facts} onChange={event => setValues({ ...values, facts: event.target.value })} placeholder="Название: значение с новой строки" /></label>
        <label className="field">Категория<select value={draft.category} onChange={event => update("category", event.target.value)}>
          {Object.entries(categories).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
        <label className="field">Площадка<input maxLength={120} value={draft.platform} onChange={event => update("platform", event.target.value)} placeholder="По желанию" /></label>
        <label className="field">Аудитория<input maxLength={300} value={draft.audience} onChange={event => update("audience", event.target.value)} placeholder="По желанию" /></label>
        <label className="field">Стиль текста<input maxLength={300} value={draft.style} onChange={event => update("style", event.target.value)} placeholder="По желанию" /></label>
      </div>}
      <Button type="submit" className="w-full" disabled={lock || !changed}>Сохранить данные</Button>
      {changed && <p className="field-note">Сохраните изменения перед запросом ассистенту.</p>}
    </form>
  </>;
}

export function ChatPanel({ product, connection, scenario, busy, dirty, send, openSettings, apply, showCard }: {
  product: Product; connection: Connection | null; scenario: Scenario;
  busy: boolean; dirty: boolean; send: (text: string) => Promise<boolean>;
  openSettings: () => void; apply: (version: string) => void; showCard: () => void;
}) {
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const pending = product.versions.find(version => version.pending);
  const analyzing = scenario === "photo";
  const hasCard = Object.values(product.card).some(value => value.length > 0);
  const resubmit = hasCard && product.stale.length > 0 && !text.trim();
  const action = analyzing ? "Проанализировать фото" : resubmit ? "Обновить карточку" : hasCard ? "Отправить правку" : "Подготовить карточку";
  const label = analyzing ? "Что проверить на фото?" : hasCard ? "Что изменить в карточке?" : "Пожелание к карточке";
  const placeholder = analyzing ? "Например, подготовь задание фотографу" : hasCard ? "Например, сократи описание до двух предложений" : "Например, сделай акцент на подключении через USB";
  const disabled = busy || dirty || (analyzing && !product.photo) || (!analyzing && hasCard && !resubmit && !text.trim());

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [product.messages.length, busy]);

  async function submit() {
    const draft = text;
    if (await send(draft)) setText(current => current === draft ? "" : current);
  }

  return <>
    <div className="panel-title"><span className="panel-icon"><Sparkles /></span><h2>Ассистент</h2></div>
    <div className="chat-log" ref={log} aria-live="polite">
      {!product.messages.length && !busy && <div className="message assistant"><span className="assistant-icon"><Sparkles /></span><div className="bubble">{analyzing
        ? "Можно попросить оценить кадр, предложить ракурсы или подготовить задание фотографу."
        : "Здесь можно уточнить детали и попросить изменить текст карточки."}</div></div>}
      {product.messages.map(message => <div key={message.id} className={`message ${message.role}`}>
        {message.role === "assistant" && <span className="assistant-icon"><Sparkles /></span>}
        <div className="bubble">
          <p>{message.text}</p>
          {message.usage && <small>{message.usage.input_tokens} вх. · {message.usage.output_tokens} вых. токенов{message.usage.reasoning_tokens !== null && ` · ${message.usage.reasoning_tokens} на рассуждения`}</small>}
        </div>
      </div>)}
      {busy && <div className="message assistant"><span className="assistant-icon"><Sparkles /></span><div className="bubble pending">Ассистент готовит ответ…</div></div>}
      {pending && <div className="notice proposal"><p>Новая версия ждёт решения. Текущая карточка сохранена.</p><Button size="small" variant="soft" onClick={() => apply(pending.id)}>Применить версию</Button></div>}
    </div>
    <div className="composer-wrap">
      {analyzing && <Button variant="ghost" size="small" onClick={showCard}>К тексту карточки</Button>}
      {!connection?.ready && <div className="connect-hint"><span>{product.demo ? "Сохранённый демопример" : "Для запросов нужен ключ ProxyAPI"}</span><button type="button" onClick={openSettings}>Подключить ключ</button></div>}
      <form className="composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label className="field">{label}<textarea rows={2} placeholder={placeholder} value={text} maxLength={4000} onChange={event => setText(event.target.value)} /></label>
        {dirty && <p className="field-note">Сначала сохраните сведения о товаре.</p>}
        <Button type="submit" variant="primary" disabled={disabled}><ArrowUp /> {action}</Button>
      </form>
    </div>
  </>;
}
