import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import { resetTime } from "../helpers/margin";
import { closer, notFound, opener, quoted, spokenParts } from "../helpers/spoken";


function Source({ source, number, note, onOpen }) {
  return <li className="margin-cite">
    <h3>{number}. {source.title}</h3>
    <blockquote><mark>{source.quote}</mark></blockquote>
    {note
      ? <button type="button" className="margin-link" aria-label={"Open note " + number + ": " + source.title} onClick={() => onOpen(source)}>Open note</button>
      : <p className="margin-muted">This note is no longer here.</p>}
  </li>;
}

export function Nearby({ nearby, notes, onOpen }) {
  const found = nearby.filter(source => notes.some(note => note._id === source.noteId));
  return <>
    <p>{notFound}{found.length > 0 && " These might help."}</p>
    {found.length > 0 && <div className="margin-row">
      {found.map((source, index) => <button key={source.noteId + ":" + index} type="button" className="bright-secondary margin-outline"
        onClick={() => onOpen(source)}>{source.title}</button>)}
    </div>}
  </>;
}

export function Answer({ entry, notes, onOpen, voice }) {
  if (entry.status === "not-found") return <div className="margin-answer"><Nearby nearby={entry.nearby} notes={notes} onOpen={onOpen} /></div>;
  const playing = voice.speaking === entry.id;
  return <div className="margin-answer">
    <p>{opener(entry)}</p>
    {entry.sentences.map((sentence, index) => <p key={index}>
      {quoted(entry, sentence) ? <>“{sentence.text}”</> : sentence.text}
      {sentence.sources.map(source => <sup key={source}>{source + 1}</sup>)}
    </p>)}
    <p>{closer(entry)}</p>
    <ol className="margin-cites" aria-label="Lines from your notes">
      {entry.sources.map((source, index) => <Source key={index} source={source} number={index + 1} onOpen={onOpen}
        note={notes.find(note => note._id === source.noteId)} />)}
    </ol>
    {voice.available && <button type="button" className="bright-secondary margin-outline"
      onClick={() => playing ? voice.stop() : voice.speak(entry.id, spokenParts(entry))}>
      {playing ? <><StopIcon aria-hidden="true" />Stop voice</> : <><PlayArrowIcon aria-hidden="true" />Listen</>}
    </button>}
  </div>;
}

export function UsedUp({ reason, resetsAt, onSearch }) {
  return <section className="margin-card" aria-label="No questions left today">
    <h2>That’s all for today</h2>
    <p>{reason ?? "Today’s free questions are used up."} Questions come back {resetTime(resetsAt)}. Search still works.</p>
    <div className="margin-row"><button type="button" className="bright-primary" onClick={onSearch}>Search instead</button></div>
  </section>;
}

