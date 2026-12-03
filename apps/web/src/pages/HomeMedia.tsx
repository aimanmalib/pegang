// Home page media and reference sections (H4, ADR 0026): the real wallet page in a phone frame, the real link preview card,
// "What Pegang does not do", questions, and the demo clip slot (hidden while content/media/home.json `clip` is null).
import media from "../../../../content/media/home.json";
import { Link } from "../router";
import { useUi } from "../ui";
import { fill } from "../i18n";
import { date, short } from "../format";
import { PhoneFrame } from "../components/PhoneFrame";

type Clip = { src: string; poster: string } | null;
const FILES = import.meta.glob<string>("../media/*.webp", { eager: true, query: "?url", import: "default" });
const file = (name: string) => FILES[`../media/${name}`] ?? "";
const NOT = ["trade", "custody", "advice", "token", "affiliation"] as const;
const FAQ = ["source", "units", "connect", "api"] as const;

export function HeroShot() {
  const { t, lang } = useUi();
  const address = short(media.wallet);
  return (
    <figure className="hero-shot">
      <PhoneFrame src={file(`wallet-${lang}.webp`)} label={fill(t.home.phoneAlt, { address })} />
      <figcaption>
        {media.captured ? fill(t.home.phoneCaption, { address, date: date(lang, media.captured) }) : null}{" "}
        <Link to={`/w/${media.wallet}`}>{t.home.phoneOpen}</Link>
      </figcaption>
    </figure>
  );
}

export function HomeClip() {
  const { t } = useUi();
  const clip = media.clip as Clip;
  if (!clip) return null;
  return (
    <figure className="home-clip">
      <video src={clip.src} poster={clip.poster} controls muted playsInline preload="none" aria-label={t.home.clipLabel} />
    </figure>
  );
}

export function HomeReference() {
  const { t, lang } = useUi();
  return (
    <>
      <section className="split home-ref">
        <div>
          <h2>{t.home.cardTitle}</h2>
          <figure className="share-card">
            <img src={file(`card-${lang}.webp`)} width={1200} height={630} decoding="async" alt={t.home.cardAlt} />
            <figcaption>{t.home.cardCaption}</figcaption>
          </figure>
        </div>
        <div>
          <h2>{t.home.notTitle}</h2>
          <ul className="not-list">
            {NOT.map((k) => (
              <li key={k}>{t.home.not[k]}</li>
            ))}
          </ul>
        </div>
      </section>
      <section className="faq">
        <h2>{t.home.faqTitle}</h2>
        {FAQ.map((k) => (
          <details key={k}>
            <summary>{t.home.faq[`${k}Q`]}</summary>
            <p>{t.home.faq[`${k}A`]}</p>
          </details>
        ))}
      </section>
    </>
  );
}
