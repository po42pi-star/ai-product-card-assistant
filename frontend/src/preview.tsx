import { Check, Clipboard, ClipboardCheck, Eye, History, ListChecks, Pencil, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "./components/ui/button";
import { asText } from "./api";
import { type Card, type Fact, type Product, fieldNames } from "./types";

export function factText(facts: Fact[]) {
  return facts.map(fact => `${fact.label}: ${fact.value}`).join("\n");
}

export function parseFacts(value: string) {
  const lines = asText(value);
  return lines.map(line => {
    const colon = line.indexOf(":");
    if (colon < 1 || !line.slice(colon + 1).trim()) throw new Error("Запишите характеристику в виде «Название: значение».");
    return { label: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() };
  });
}

export function Copy({ text, label, onError }: { text: string; label: string; onError: (message: string) => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      onError("Не удалось скопировать текст. Повторите или скачайте карточку.");
    }
  }

  return <Button variant="ghost" size="icon" className="copy" aria-label={copied ? "Скопировано" : label} title={copied ? "Скопировано" : label} onClick={copy} disabled={!text}>
    {copied ? <ClipboardCheck /> : <Clipboard />}
  </Button>;
}

type PreviewProps = {
  product: Product;
  saveCard: (card: Card, revision: number) => Promise<boolean>;
  onError: (message: string) => void;
  openHistory: () => void;
  lock: boolean;
  onEditing: (value: boolean) => void;
};

export function Preview({ product, saveCard, onError, openHistory, lock, onEditing }: PreviewProps) {
  const [draft, setDraft] = useState<{ card: Card; specs: string; benefits: string; revision: number } | null>(null);
  const card = product.card;
  const hasCard = Object.values(card).some(value => value.length > 0);
  async function save() {
    if (!draft) return;
    try {
      const current = { ...draft.card, specs: parseFacts(draft.specs), benefits: asText(draft.benefits) };
      if (await saveCard(current, draft.revision)) closeEditor();
    } catch (error) {
      onError((error as Error).message);
    }
  }

  function closeEditor() {
    setDraft(null);
    onEditing(false);
  }

  return <>
    <div className="preview-toolbar">
      <div className="segmented" aria-label="Режим карточки">
        <Button size="small" variant="ghost" className={!draft ? "active" : ""} onClick={closeEditor} aria-pressed={!draft}><Eye /> Предпросмотр</Button>
        <Button size="small" variant="ghost" className={draft ? "active" : ""} aria-pressed={Boolean(draft)} onClick={() => { setDraft(draft ?? { card: { ...card }, specs: factText(card.specs), benefits: card.benefits.join("\n"), revision: product.revision }); onEditing(true); }}><Pencil /> Редактировать</Button>
      </div>
      <Button variant="outline" size="icon" aria-label="История версий" title="История версий" onClick={openHistory}><History /></Button>
    </div>
    {product.stale.length > 0 && <div className="notice" role="status"><strong>Проверьте карточку после изменения исходных данных</strong><br />{product.stale.map(field => fieldNames[field] || field).join(", ")}.</div>}
    {draft ? <form className="card-surface edit-card" onSubmit={event => { event.preventDefault(); void save(); }}>
      <h2>Редактирование карточки</h2>
      {(["title", "short", "full"] as const).map(field => <label className="field" key={field}>{fieldNames[field]}
        {field === "title" ? <input value={draft.card[field]} maxLength={300} onChange={event => setDraft({ ...draft, card: { ...draft.card, [field]: event.target.value } })} />
          : <textarea rows={field === "short" ? 3 : 6} maxLength={field === "short" ? 2000 : 6000} value={draft.card[field]} onChange={event => setDraft({ ...draft, card: { ...draft.card, [field]: event.target.value } })} />}
      </label>)}
      <label className="field">Преимущества<textarea rows={4} value={draft.benefits} onChange={event => setDraft({ ...draft, benefits: event.target.value })} placeholder="Каждое преимущество с новой строки" /></label>
      <label className="field">Характеристики<textarea rows={4} value={draft.specs} onChange={event => setDraft({ ...draft, specs: event.target.value })} placeholder="Название: значение" /></label>
      <div className="row"><Button variant="primary" type="submit" disabled={lock}><Check /> Сохранить правки</Button><Button onClick={closeEditor}>Отмена</Button></div>
    </form> : <article className="card-surface">
      <div className="card-content">
        {hasCard ? <>
          {card.title && <div className="headline-line"><h2>{card.title}</h2><Copy text={card.title} label="Копировать название" onError={onError} /></div>}
          {card.short && <div className="headline-line short-text"><p>{card.short}</p><Copy text={card.short} label="Копировать краткое описание" onError={onError} /></div>}
          {card.benefits.length > 0 && <section className="document-section">
            <div className="headline-line"><h3><Sparkles /> Преимущества</h3><Copy text={card.benefits.map(item => `• ${item}`).join("\n")} label="Копировать преимущества" onError={onError} /></div>
            <ul className="benefit-list">{card.benefits.map((benefit, index) => <li key={index}><Check /> <span>{benefit}</span></li>)}</ul>
          </section>}
          {card.specs.length > 0 && <section className="document-section"><div className="headline-line"><h3><ListChecks /> Характеристики</h3><Copy text={factText(card.specs)} label="Копировать характеристики" onError={onError} /></div>
            <dl className="specs">{card.specs.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
          </section>}
          {card.full && <section className="document-section"><div className="headline-line"><h3>Полное описание</h3><Copy text={card.full} label="Копировать полное описание" onError={onError} /></div><p className="long-text">{card.full}</p></section>}
        </> : <div className="empty-card"><h2>Карточка пока пуста</h2><p>Добавьте сведения о товаре и отправьте запрос ассистенту или заполните карточку вручную.</p></div>}
      </div>
    </article>}
    {(product.notice.questions.length > 0 || product.notice.remarks.length > 0) && <section className="notice notes" aria-label="Вопросы и замечания">
      <h3>Уточнения к карточке</h3><ul>{[...product.notice.questions, ...product.notice.remarks].map((line, index) => <li key={index}>{line}</li>)}</ul>
    </section>}
  </>;
}
