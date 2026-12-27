// The front page of a service, in the look of the website: the words on blush, the service's own
// picture beside them, leaf shadows above both. Phone: words, actions, then the picture below.
import { publicUrl } from '../lib/url.js';

const PICTURES = {
  nails: { hand: 'hand-done.webp' },
  hair: { room: 'panel-hair.webp', person: 'cut-hair-copper.webp' },
  beard: { room: 'panel-beard.webp', person: 'cut-beard.webp' },
  polish: { room: 'panel-nails.webp', person: 'cut-nails-classic-red.webp' },
};
const file = (f) => publicUrl(`site/${f}`);

export default function Front({ look = 'nails', bar, eyebrow, title, sub, lead, children, className = '' }) {
  const p = PICTURES[look];
  return (
    <main className={`front ${className}`} data-theme="light">
      <div className="front-leaves" style={{ backgroundImage: `url(${file('leaves.webp')})` }} aria-hidden />
      {bar}
      <div className="front-body">
        <section className="front-copy">
          {eyebrow ? <p className="front-eyebrow">{eyebrow}</p> : null}
          <h1>{title}</h1>
          {sub}
          {lead ? <p className="front-lead">{lead}</p> : null}
          <div className="front-actions">{children}</div>
        </section>
        <div className={`front-pic ${p.hand ? 'is-hand' : 'is-room'}`} aria-hidden>
          {p.hand ? <img src={file(p.hand)} alt="" /> : null}
          {p.room ? <img className="front-room" src={file(p.room)} alt="" /> : null}
          {p.person ? <img className={`front-person is-${look}`} src={file(p.person)} alt="" /> : null}
        </div>
      </div>
    </main>
  );
}
