import { ImageIcon, ImagePlus, ScanLine, Sparkles } from "lucide-react";
import { Button } from "./components/ui/button";
import type { Photo, PhotoReport } from "./types";

export function PhotoFile({ label, disabled, pick }: { label: string; disabled: boolean; pick: (file: File) => void }) {
  return <label className="button button-outline button-small upload-label">
    <ImagePlus /> {label}
    <input type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} aria-label={label} onChange={event => {
      const file = event.target.files?.[0];
      if (file) pick(file);
      event.currentTarget.value = "";
    }} />
  </label>;
}

export function FutureImages() {
  return <div className="future-images">
    <div><Sparkles /><strong>Сгенерированные изображения</strong></div>
    <p>Здесь появятся изображения, созданные по описанию товара.</p>
    <span>В разработке</span>
  </div>;
}

export function PhotoArea({ photo, expanded, setExpanded, lock, busy, onUpload, onAnalyze, onView }: {
  photo: Photo | null; expanded: boolean; setExpanded: (open: boolean) => void;
  lock: boolean; busy: boolean; onUpload: (file: File) => void;
  onAnalyze: () => void; onView: () => void;
}) {
  return <details className="photo-area" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><ImageIcon /><strong>Фото и изображения</strong><span>{photo ? "Фото добавлено" : "По желанию"}</span></summary>
    <div className="photo-area-body">
      <div className="original-photo">
        {photo && <a className="photo-thumbnail" href={photo.url} target="_blank" rel="noreferrer" title="Открыть исходное фото">
          <img src={photo.url} alt="Загруженное фото товара" />
        </a>}
        <div>
          <h3>Исходное фото</h3>
          {!photo && <p className="field-note">JPEG, PNG или WebP · до 10 МБ</p>}
          <div className="row photo-tools">
            <PhotoFile label={photo ? "Заменить фото" : "Загрузить фото"} disabled={lock} pick={onUpload} />
            {photo && <Button size="small" variant="soft" onClick={onAnalyze} disabled={busy || lock}><ScanLine /> Проанализировать</Button>}
            {photo?.report && <Button size="small" variant="ghost" onClick={onView}>Посмотреть разбор</Button>}
          </div>
        </div>
      </div>
      {photo?.previous_report && <p className="field-note">Предыдущий разбор относится к другому фото.</p>}
      <FutureImages />
    </div>
  </details>;
}

export function PhotoAnalysis({ report, busy, upload }: { report: PhotoReport | null; busy: boolean; upload: () => void }) {
  if (!report) return <article className="card-surface photo-result">
    <h2>Разбор фотографии</h2>
    <p>{busy ? "Ассистент оценивает фотографию…" : "Здесь появится оценка фона, света, ракурса и деталей."}</p>
    {!busy && <Button variant="soft" onClick={upload}>Перейти к фото товара</Button>}
  </article>;

  const sections = [
    { title: "Наблюдения", items: report.observations },
    { title: "Предположения", items: report.assumptions },
    { title: "Качество кадра", items: report.quality },
    { title: "Дополнительные кадры", items: report.shots },
    { title: "Задание фотографу", items: report.brief ? [report.brief] : [] },
    { title: "Промпт для внешнего генератора", items: report.image_prompt ? [report.image_prompt] : [] },
  ];
  return <article className="card-surface photo-result"><h2>Разбор фотографии</h2>{sections.filter(section => section.items.length > 0).map(section =>
    <section key={section.title}><h3>{section.title}</h3><ul>{section.items.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}</article>;
}
