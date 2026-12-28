import { useEffect, useRef, useState } from 'react'
import { FileUp, Music, Play, Square, Volume2 } from 'lucide-react'
import { npcSounds, type AudioFile, type AudioKind, type Media } from '../core/art.ts'
import { task, report, leaveArt } from '../core/store.ts'
import { readMidi, midiPreview } from '../formats/midi.ts'
import { readSynth, sampleRate, synthPreview } from '../formats/synth.ts'
import {
  ArtList,
  References,
  ReviewButton,
  SymbolInput,
  proposedSymbol,
  useAsset,
  useDraft,
  type ArtProps,
} from './art-shared.tsx'

function time(duration: number) {
  return duration < 60
    ? duration.toFixed(2) + ' s'
    : Math.floor(duration / 60) + ' min ' + Math.floor(duration % 60) + ' s'
}

export function Audition({ file, reviewing }: { file: AudioFile; reviewing: boolean }) {
  const [volume, adjust] = useState(0.2),
    [playing, play] = useState(false)
  const audio = useRef<{ ctx: AudioContext; gain: GainNode; source: AudioBufferSourceNode }>(null)
  function stop() {
    const active = audio.current
    if (!active) return
    audio.current = null
    active.source.onended = null
    active.source.stop()
    void active.ctx.close().catch(report)
    play(false)
  }
  useEffect(() => {
    if (reviewing) stop()
    return stop
  }, [file, reviewing])
  function start() {
    stop()
    try {
      const data =
        file.kind === 'synth'
          ? synthPreview(readSynth(file.bytes))
          : midiPreview(readMidi(file.bytes), sampleRate)
      if (!data.length) throw Error('This file has no playable duration.')
      const ctx = new AudioContext()
      const buffer = ctx.createBuffer(1, data.length, sampleRate)
      buffer.getChannelData(0).set(data)
      const source = ctx.createBufferSource(),
        gain = ctx.createGain()
      gain.gain.value = volume
      source.buffer = buffer
      source.connect(gain).connect(ctx.destination)
      audio.current = { ctx, gain, source }
      source.onended = () => {
        if (audio.current?.source === source) stop()
      }
      source.start()
      play(true)
      void ctx.resume().catch((e) => {
        if (audio.current?.ctx === ctx) {
          stop()
          report(e)
        }
      })
    } catch (e) {
      stop()
      report(e)
    }
  }
  return (
    <div className="artAudition">
      <div className="artRow">
        <strong>{time(file.duration)}</strong>
        {file.tracks !== undefined && (
          <span>
            {file.tracks} {file.tracks === 1 ? 'track' : 'tracks'}
          </span>
        )}
        <small>{file.bytes.length.toLocaleString()} bytes</small>
      </div>
      <div className="artRow">
        <button className="artAction" disabled={playing} onClick={start}>
          <Play />
          Audition
        </button>
        <button disabled={!playing} onClick={stop}>
          <Square />
          Stop
        </button>
        <Volume2 />
        <input
          type="range"
          aria-label="Preview volume"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => {
            const value = +e.target.value / 100
            if (audio.current) audio.current.gain.gain.value = value
            adjust(value)
          }}
        />
        <small>{Math.round(volume * 100)}%</small>
      </div>
      <small>
        {file.kind === 'midi'
          ? 'First 30 seconds with a simple tone. Instrument programs and controller effects are omitted.'
          : 'One pass at 22,050 Hz. Noise and filtering can differ in Play.'}
      </small>
    </div>
  )
}

function MediaDetail({ entry, kind, reviewing }: { entry: Media; kind: AudioKind; reviewing: boolean }) {
  const asset = useAsset(entry.file, () => window.studio.audio(kind, entry.file))
  const refs = useAsset(entry.symbol, () => window.studio.references(kind, entry.symbol))
  return (
    <div className="artMediaDetail">
      <div className="artRow">
        {kind === 'midi' ? <Music /> : <Volume2 />}
        <strong>{entry.symbol}</strong>
      </div>
      <code>{entry.file || 'No matching source'}</code>
      <div className="artRow">
        <span>
          {entry.category === 'synth'
            ? 'Sound'
            : entry.category === 'unknown'
              ? 'MIDI'
              : entry.category === 'song'
                ? 'Song'
                : 'Jingle'}{' '}
          · ID {entry.id ?? 'unassigned'}
        </span>
        {kind === 'synth' && <span>Order · {entry.order ?? 'missing'}</span>}
      </div>
      {entry.issues.map((text) => (
        <p className="danger" key={text}>
          {text}
        </p>
      ))}
      {asset.error && !entry.issues.some((s) => asset.error?.includes(s)) && (
        <p className="danger">Read only · {asset.error}</p>
      )}
      {asset.value && <Audition file={asset.value} reviewing={reviewing} />}
      {refs.value && <References rows={refs.value} />}
      {refs.error && <p className="danger">{refs.error}</p>}
    </div>
  )
}

function ImportAudio({
  file,
  project,
  reviewing,
  cancel,
}: { file: AudioFile; cancel: () => void } & ArtProps) {
  const [symbol, rename] = useState(proposedSymbol(file.name))
  const [category, assign] = useState<'song' | 'jingle'>('song')
  const [npc, select] = useState(''),
    [parameter, choose] = useState(npcSounds[0])
  const npcs = project.catalog.npc.filter((d) => d.id >= 0)
  const valid = !npc || npcs.some((d) => d.symbol === npc)
  useDraft(true)
  return (
    <div className="artMediaDetail">
      <strong>
        Import {file.name}.{file.kind === 'midi' ? 'mid' : 'synth'}
      </strong>
      <Audition file={file} reviewing={reviewing} />
      <SymbolInput value={symbol} change={rename} />
      {file.kind === 'synth' ? (
        <>
          <strong>Assign to an NPC · optional</strong>
          <div className="artRow">
            <label className="artField">
              NPC symbol
              <input
                aria-label="NPC symbol"
                placeholder="Leave unassigned"
                list="sound-npcs"
                value={npc}
                onChange={(e) => select(e.target.value)}
              />
            </label>
            <datalist id="sound-npcs">
              {npcs
                .filter((d) => d.symbol.includes(npc))
                .slice(0, 80)
                .map((d) => (
                  <option key={d.symbol} value={d.symbol}>
                    {d.name}
                  </option>
                ))}
            </datalist>
            <label className="artField">
              Action
              <select aria-label="Sound parameter" value={parameter} onChange={(e) => choose(e.target.value)}>
                {npcSounds.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          {!valid && <small className="danger">Choose a registered NPC.</small>}
          <small>
            Registration appends one ID to synth.pack and one entry to synth.order. Assignment updates the
            shared NPC definition.
          </small>
        </>
      ) : (
        <>
          <label className="artField">
            Category
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => assign(e.target.value as 'song' | 'jingle')}
            >
              <option value="song">Background song</option>
              <option value="jingle">Jingle</option>
            </select>
          </label>
          <p>
            Both folders share midi.pack IDs. Import keeps the supplied bytes. Add area or script triggers
            separately.
          </p>
        </>
      )}
      <div className="artRow">
        <button onClick={cancel}>Cancel import</button>
        <ReviewButton
          draft={
            file.kind === 'midi'
              ? { kind: 'midi', symbol, bytes: file.bytes, category }
              : valid
                ? {
                    kind: 'synth',
                    symbol,
                    bytes: file.bytes,
                    npc: npc ? { symbol: npc, parameter } : undefined,
                  }
                : undefined
          }
        />
      </div>
    </div>
  )
}

export function AudioEditor(props: ArtProps) {
  const { selection, reviewing } = props
  const kind = selection.tool === 'synth' ? 'synth' : 'midi'
  const library = useAsset(kind, () => window.studio.media(kind))
  const [selected, select] = useState<Media>()
  const [category, filter] = useState('all')
  const [imported, load] = useState<AudioFile>()
  const items = (library.value ?? []).filter(
    (d) => category === 'all' || d.category === category || (category === 'issues' && d.issues.length),
  )
  const entry = items.find((e) => (selected ? e === selected : e.symbol === selection.symbol)) ?? items[0]
  function pick() {
    if (imported && !leaveArt()) return
    void task('Checking audio', async () => {
      const asset = await window.studio.pickAsset(kind)
      if (asset?.kind === kind) load(asset)
    })
  }
  const title = kind === 'synth' ? 'sounds' : 'music'
  return (
    <div className="artColumns audioColumns">
      <ArtList
        title={title}
        items={items}
        active={!imported ? entry : undefined}
        select={(e) => {
          load(undefined)
          select(e)
        }}
        describe={(e) => [e.symbol, e.file, e.id, e.category, ...e.issues].join(' ')}
        render={(e) => (
          <>
            <span className="ellipsis">
              {e.id ?? '—'} · {e.symbol}
            </span>
            <small className={'ellipsis' + (e.issues.length ? ' danger' : '')}>
              {e.issues.join(' · ') ||
                (kind === 'synth'
                  ? 'Order ' + e.order + ' · ' + e.file
                  : e.category + ' · ' + e.tracks + ' tracks · ' + time(e.duration!))}
            </small>
          </>
        )}
      >
        <button className="artAction" onClick={pick}>
          <FileUp />
          {kind === 'synth' ? 'Import sound' : 'Import MIDI'}
        </button>
        <select aria-label="Library filter" value={category} onChange={(e) => filter(e.target.value)}>
          <option value="all">All {title}</option>
          {kind === 'midi' && (
            <>
              <option value="song">Songs</option>
              <option value="jingle">Jingles</option>
            </>
          )}
          <option value="issues">Needs attention</option>
        </select>
      </ArtList>
      {imported ? (
        <ImportAudio key={imported.name} {...props} file={imported} cancel={() => load(undefined)} />
      ) : entry ? (
        <MediaDetail key={entry.file + entry.symbol} entry={entry} reviewing={reviewing} kind={kind} />
      ) : (
        <p>{library.error ?? (library.value ? 'No matching media.' : 'Loading library…')}</p>
      )}
    </div>
  )
}
