import type { SourceGroup } from "@/lib/zrodla";

// Źródła odpowiedzi podzielone na kategorie. Wspólne dla czatu i dashboardu.
export default function SourceList({ groups, fetchedAt }: { groups: SourceGroup[]; fetchedAt?: string }) {
  if (groups.length === 0) return null;
  return (
    <div className="sources">
      <strong>Źródła</strong>
      {groups.map(({ nazwa, zrodla }) => (
        <section key={nazwa} className="source-group" aria-label={`Źródła: ${nazwa}`}>
          <h4>{nazwa}</h4>
          <ul>
            {zrodla.map(({ url, tytul }) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  {tytul}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {fetchedAt && <span className="small">pobrano: {fetchedAt}</span>}
    </div>
  );
}
