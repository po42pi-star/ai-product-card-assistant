import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Download, Layers3, LoaderCircle, PackageOpen, Plus, Settings2, X } from "lucide-react";
import { api } from "./api";
import { Button } from "./components/ui/button";
import { ChatPanel, SourcePanel } from "./panels";
import { PhotoAnalysis, PhotoArea } from "./photos";
import { Starter, type StartRequest } from "./starter";
import { Copy, factText, Preview } from "./preview";
import { type Card, type Connection, type Product, type ProductSummary, type Scenario, type Source } from "./types";

function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="dialog" aria-label={title} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-content"><div className="dialog-header"><h2>{title}</h2><Button size="icon" variant="ghost" onClick={close} aria-label="Закрыть"><X /></Button></div>{children}</div>
  </dialog>;
}

function Settings({ connection, onChange, onError, close }: {
  connection: Connection; onChange: (connection: Connection) => void; onError: (message: string) => void; close: () => void;
}) {
  const [mode, setMode] = useState(!connection.server_available ? "own" : connection.mode);
  const [model, setModel] = useState(connection.model);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  async function act(action: "save" | "disconnect" | "test") {
    setBusy(true);
    setMessage("");
    setConfirm(false);
    try {
      if (action === "test") {
        const used = await api<{ message: string; usage: { total_tokens: number } | null }>("/connection/test", "POST");
        setMessage(used.usage ? `${used.message} Токенов по данным API: ${used.usage.total_tokens}.` : used.message);
      } else {
        const next = action === "save" ? await api<Connection>("/connection", "PUT", { mode, model, key }) : await api<Connection>("/connection/key", "DELETE");
        onChange(next);
        setMode(next.mode);
        setModel(next.model);
        setKey("");
        setMessage(action === "save" ? "Настройки сохранены." : "Ключ отключён.");
      }
    } catch (error) {
      const problem = (error as Error).message;
      setMessage(problem);
      onError(problem);
    } finally { setBusy(false); }
  }

  return <Modal title="Подключение ProxyAPI" close={close}>
    <p className="field-note">Активный режим: {connection.mode === "server" ? "серверные настройки" : "собственный ключ"} · {connection.model}</p>
    <form className="settings-form" onSubmit={event => { event.preventDefault(); void act("save"); }}>
      <label className="field">Режим<select value={mode} onChange={event => setMode(event.target.value as Connection["mode"])}>
        <option value="server">Ключ из серверных настроек</option><option value="own">Собственный ключ</option>
      </select></label>
      {mode === "server" && !connection.server_available && <p className="field-note">В серверных настройках ключ отсутствует.</p>}
      {mode === "own" && <label className="field">Ключ ProxyAPI<input type="password" autoComplete="new-password" spellCheck={false} value={key} maxLength={1024} onChange={event => setKey(event.target.value)} placeholder="Хранится до остановки сервера" /></label>}
      <label className="field">Модель<select value={model} onChange={event => setModel(event.target.value)}>{connection.available.map(id => <option key={id} value={id}>{id}</option>)}</select></label>
      <div className="row"><Button variant="primary" type="submit" disabled={busy}>Сохранить</Button>{connection.mode === "own" && connection.ready && <Button disabled={busy} onClick={() => void act("disconnect")}>Отключить ключ</Button>}</div>
    </form>
    <div className="settings-test">
      {confirm ? <><p className="notice">Будет отправлен короткий запрос выбранной модели. Расходуется баланс активного ключа.</p><div className="row"><Button variant="soft" disabled={busy} onClick={() => void act("test")}>Запустить проверку</Button><Button disabled={busy} onClick={() => setConfirm(false)}>Отмена</Button></div></>
        : <Button disabled={busy || !connection.ready} onClick={() => setConfirm(true)}>Проверить подключение</Button>}
      {message && <p role="status" className="field-note">{message}</p>}
    </div>
  </Modal>;
}

function markdown(card: Card) {
  const sections = [
    card.title && `# ${card.title}`,
    card.short,
    card.full && `## Полное описание\n\n${card.full}`,
    card.benefits.length > 0 && `## Преимущества\n\n${card.benefits.map(value => `- ${value}`).join("\n")}`,
    card.specs.length > 0 && `## Характеристики\n\n${factText(card.specs)}`,
  ];
  return sections.filter(Boolean).join("\n\n");
}

function download(card: Card, format: "md" | "json") {
  const body = format === "md" ? markdown(card) : JSON.stringify(card, null, 2);
  const url = URL.createObjectURL(new Blob([body + "\n"], { type: format === "md" ? "text/markdown;charset=utf-8" : "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${card.title.trim().replace(/[^\p{L}\p{N}-]+/gu, "-").slice(0, 100) || "карточка"}.${format}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Tab = "source" | "card" | "chat";
const activeProductKey = "studio-active-product";

function remember(id: string) {
  try {
    if (id) localStorage.setItem(activeProductKey, id);
    else localStorage.removeItem(activeProductKey);
  } catch { /* The studio also works without local storage. */ }
}

function lastProduct() {
  try { return localStorage.getItem(activeProductKey); }
  catch { return null; }
}

function photoForm(file: File) {
  const data = new FormData();
  data.append("image", file);
  return data;
}

export function App() {
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [lock, setLock] = useState(false);
  const [busyProducts, setBusyProducts] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Scenario>("create");
  const [tab, setTab] = useState<Tab>("card");
  const [modal, setModal] = useState<"settings" | "history" | null>(null);
  const [confirmPhoto, setConfirmPhoto] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  const [dirty, setDirty] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const selected = useRef("");
  const editing = useRef(false);

  function accept(next: Product) {
    if (selected.current === next.id) {
      setProduct(current => current?.id === next.id && current.revision > next.revision ? current : next);
    }
    setProducts(current => [{ id: next.id, name: next.name, demo: next.demo }, ...current.filter(item => item.id !== next.id)]);
  }

  async function open(id: string) {
    selected.current = id;
    editing.current = false;
    setDirty(false);
    setPhotosOpen(false);
    setError("");
    setMode("create");
    setTab("card");
    try {
      const next = await api<Product>(`/products/${id}`);
      if (selected.current === id) remember(id);
      accept(next);
    } catch (problem) { setError((problem as Error).message); }
  }

  async function init() {
    setLoading(true);
    setError("");
    try {
      const [list, settings] = await Promise.all([api<ProductSummary[]>("/products"), api<Connection>("/connection")]);
      setProducts(list);
      setConnection(settings);
      const last = lastProduct();
      if (last && list.some(item => item.id === last)) await open(last);
    } catch (problem) {
      setError((problem as Error).message);
    } finally { setLoading(false); }
  }

  useEffect(() => { void init(); }, []);

  function home() {
    selected.current = "";
    remember("");
    editing.current = false;
    setDirty(false);
    setError("");
    setProduct(null);
  }

  async function begin(request: StartRequest) {
    if (request.run && !connection?.ready) return false;
    setLock(true);
    setError("");
    let next: Product | undefined;
    try {
      const name = request.notes.trim().split(/[\n,.]/, 1)[0].slice(0, 100).trim();
      next = await api<Product>("/products", "POST", { name, notes: request.notes, original: request.original });
      selected.current = next.id;
      remember(next.id);
      editing.current = false;
      setDirty(false);
      setMode(request.mode);
      setTab("card");
      setPhotosOpen(request.mode === "photo");
      accept(next);
      if (request.file) {
        next = await api<Product>(`/products/${next.id}/photo`, "POST", photoForm(request.file));
        accept(next);
      }
    } catch (problem) {
      setError((problem as Error).message);
      if (next) setTab("source");
      return false;
    } finally { setLock(false); }

    if (request.run) {
      if (request.mode === "photo") setConfirmPhoto(request.text);
      else void action(next, request.mode, request.text);
    }
    return true;
  }

  async function mutate(path: string, method: string, data?: object) {
    setLock(true);
    setError("");
    try {
      accept(await api<Product>(path, method, data));
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally { setLock(false); }
  }

  async function action(target: Product, scenario: Scenario, text: string) {
    if (busyProducts.includes(target.id)) return false;
    if (!connection?.ready) {
      setModal("settings");
      return false;
    }
    const { id, revision } = target;
    setBusyProducts(current => [...current, id]);
    setError("");
    try {
      const result = await api<{ product: Product; proposal: string | null }>(`/products/${id}/assistant`, "POST", { scenario, text });
      accept(result.product);
      if (result.proposal && !editing.current && selected.current === id && result.product.revision === revision) {
        try {
          accept(await api<Product>(`/products/${id}/versions/${result.proposal}/apply`, "POST", { revision }));
        } catch {
          accept(await api<Product>(`/products/${id}`));
        }
      }
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally {
      setBusyProducts(current => current.filter(value => value !== id));
    }
  }

  function showPhotos() {
    setPhotosOpen(true);
    setTab("source");
  }

  function showCard() {
    setMode("create");
    setTab("card");
  }

  function send(text: string) {
    if (!product || dirty) return Promise.resolve(false);
    if (mode === "photo") {
      if (product.photo) setConfirmPhoto(text);
      else setError("Сначала загрузите фотографию товара.");
      return Promise.resolve(false);
    }
    const hasCard = Object.values(product.card).some(value => value.length > 0);
    if (hasCard || product.source.original) {
      return action(product, "improve", text.trim() || "Обнови карточку по сохранённым сведениям о товаре.");
    }
    return action(product, "create", text);
  }

  if (loading) return <main className="boot"><LoaderCircle className="spin" /> Открываем студию…</main>;

  const busy = product ? busyProducts.includes(product.id) : false;
  const cardText = product ? markdown(product.card) : "";
  const historyVersion = product?.versions.find(item => item.id === version);
  const demo = products.find(item => item.demo);

  return <div className="workspace">
    <header className="masthead">
      <button type="button" className="brand" onClick={home} disabled={lock}><span className="brand-icon"><Layers3 /></span><span>Студия товара</span></button>
      <span className="masthead-divider" />
      {(product || products.some(item => !item.demo)) && <details className="dropdown product-dropdown">
        <summary><PackageOpen /><span>{product?.name || "Мои товары"}</span><ChevronDown /></summary>
        <div className="dropdown-body">{products.map(item => <button key={item.id} type="button" aria-current={item.id === product?.id ? "true" : undefined} onClick={event => { event.currentTarget.closest("details")!.open = false; void open(item.id); }}>{item.name}{item.demo && <small>Демо</small>}</button>)}</div>
      </details>}
      <div className="header-actions">
        {product && <Button size="small" variant="ghost" onClick={home} disabled={lock} className="new-product" aria-label="Новый товар"><Plus /><span>Новый товар</span></Button>}
        <Button size="icon" onClick={() => setModal("settings")} disabled={!connection} aria-label="Настройки" title="Настройки"><Settings2 /></Button>
      </div>
    </header>
    {error && <div className="error-banner" role="alert"><span>{error}</span><Button variant="ghost" size="icon" aria-label="Закрыть сообщение" onClick={() => setError("")}><X /></Button></div>}
    {!product ? (connection ? <Starter connection={connection} busy={lock} demo={Boolean(demo)}
      connect={() => setModal("settings")} openDemo={() => { if (demo) void open(demo.id); }} begin={begin} />
      : <main className="boot empty-workspace"><PackageOpen /><h1>Студия товара</h1><Button onClick={() => void init()}>Повторить подключение</Button></main>) : <>
      <div className="workspace-title">
        <div className="title-main"><h1>{product.name}</h1>{product.demo && <span className="demo-label">Демопример</span>}<span className={dirty ? "saving unsaved" : "saving"} role="status">{lock ? <LoaderCircle className="spin" /> : !dirty && <Check />}{lock ? "Сохраняем" : dirty ? "Есть несохранённые изменения" : "Сохранено локально"}</span></div>
        <div className="row card-actions">
          <Copy text={cardText} label="Копировать всю карточку" onError={setError} />
          <details className="dropdown download-dropdown">
            <summary aria-disabled={!cardText} onClick={event => { if (!cardText) event.preventDefault(); }}><Download /> Скачать <ChevronDown /></summary>
            <div className="dropdown-body"><button type="button" onClick={event => { download(product.card, "md"); event.currentTarget.closest("details")!.open = false; }}>Markdown (.md)</button><button type="button" onClick={event => { download(product.card, "json"); event.currentTarget.closest("details")!.open = false; }}>JSON (.json)</button></div>
          </details>
        </div>
      </div>
      <nav className="mobile-tabs" aria-label="Разделы студии">
        {([["source", "Товар"], ["chat", "Диалог"], ["card", mode === "photo" ? "Разбор фото" : "Карточка"]] as const).map(([id, title]) =>
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{title}</button>)}
      </nav>
      <main className="studio">
        <aside className={`pane data-pane ${tab === "source" ? "mobile-current" : ""}`} aria-label="Товар">
          <SourcePanel key={product.id} product={product} lock={lock} onError={setError} onDirty={setDirty}
            onSave={(source: Source) => mutate(`/products/${product.id}/source`, "PUT", { source, revision: product.revision })} />
          <PhotoArea photo={product.photo} expanded={photosOpen} setExpanded={setPhotosOpen} lock={lock} busy={busy}
            onUpload={file => { void mutate(`/products/${product.id}/photo`, "POST", photoForm(file)); }}
            onAnalyze={() => {
              setMode("photo");
              setTab("card");
              if (dirty) setError("Сначала сохраните сведения о товаре.");
              else setConfirmPhoto("");
            }}
            onView={() => { setTab("card"); setMode("photo"); }} />
        </aside>
        <section className={`preview-pane ${tab === "card" ? "mobile-current" : ""}`} aria-label={mode === "photo" ? "Разбор фото" : "Карточка товара"}>
          <div hidden={mode === "photo"}>
            <Preview key={product.id} product={product} saveCard={(card, revision) => mutate(`/products/${product.id}/card`, "PUT", { card, revision })}
              lock={lock} onError={setError} openHistory={() => { setVersion(""); setModal("history"); }} onEditing={value => { editing.current = value; }} />
          </div>
          {mode === "photo" && <><div className="preview-toolbar"><Button onClick={showCard}>К тексту карточки</Button></div>
            <PhotoAnalysis report={product.photo?.report ?? null} busy={busy} upload={showPhotos} /></>}
        </section>
        <aside className={`pane assistant-pane ${tab === "chat" ? "mobile-current" : ""}`} aria-label="Диалог">
          <ChatPanel key={product.id} product={product} connection={connection} scenario={mode} busy={busy} dirty={dirty}
            send={send} openSettings={() => setModal("settings")} showCard={showCard} apply={id => { setVersion(id); setModal("history"); }} />
        </aside>
      </main>
    </>}
    {modal === "settings" && connection && <Settings connection={connection} onChange={setConnection} onError={setError} close={() => setModal(null)} />}
    {modal === "history" && product && <Modal title="История версий" close={() => setModal(null)}>
      {product.versions.length === 0 && <p className="field-note">Сохранённые версии появятся после первой правки.</p>}
      <div className="versions-list">{product.versions.map(item => <Button variant={item.id === version ? "soft" : "outline"} key={item.id} onClick={() => setVersion(item.id)}>{item.kind} · {new Date(item.created_at).toLocaleString("ru-RU")}{item.pending && " · Предложение"}</Button>)}</div>
      {historyVersion && <><pre className="version-preview">{markdown(historyVersion.card) || "Пустая карточка"}</pre>
        <Button variant="primary" disabled={lock} onClick={async () => {
          if (await mutate(`/products/${product.id}/versions/${version}/apply`, "POST", { revision: product.revision })) {
            setModal(null);
          }
        }}>{historyVersion.pending ? "Применить версию" : "Восстановить версию"}</Button></>}
    </Modal>}
    {confirmPhoto !== null && product && <Modal title="Проанализировать фото" close={() => setConfirmPhoto(null)}>
      <p className="confirm-copy">Фото будет передано через ProxyAPI внешней модели. Запрос расходует баланс активного ключа.</p>
      <div className="row">
        <Button variant="primary" disabled={busy} onClick={() => { const text = confirmPhoto; setConfirmPhoto(null); void action(product, "photo", text); }}>Проанализировать фото</Button>
        <Button onClick={() => setConfirmPhoto(null)}>Отмена</Button>
      </div>
    </Modal>}
  </div>;
}
