import { useEffect, useRef } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { oneDark } from '@codemirror/theme-one-dark'

interface Props {
  value: string
  onChange: (next: string) => void
  readOnly: boolean
  /**
   * Pedido de posicionamento vindo do terminal (link de log ou `edit`).
   * `seq` muda a cada pedido: clicar duas vezes na mesma linha reposiciona.
   * Posicionar funciona com o editor bloqueado — o que o gate de diagnóstico
   * impede é *editar*, não ver. `readOnly` continua mandando.
   */
  focusLine?: { line: number; seq: number }
}

const EDITOR_THEME = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: '#0d1117' },
  '.cm-scroller': { fontFamily: "'JetBrains Mono', ui-monospace, monospace", lineHeight: '1.6' },
  '.cm-gutters': { backgroundColor: '#0d1117', border: 'none', color: '#3d4757' },
  '.cm-activeLine': { backgroundColor: '#161b22' },
  '.cm-activeLineGutter': { backgroundColor: '#161b22', color: '#8b949e' },
})

export function Editor({ value, onChange, readOnly, focusLine }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const lockRef = useRef(new Compartment())
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const focusSeq = focusLine?.seq ?? 0

  useEffect(() => {
    if (!hostRef.current) return
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          // Tab fica com o navegador: `indentWithTab` prendia o foco no editor
          // (WCAG 2.1.2). A indentação continua no Enter e em Mod-] / Mod-[,
          // que já vêm no defaultKeymap.
          keymap.of([...defaultKeymap, ...historyKeymap]),
          javascript(),
          oneDark,
          EDITOR_THEME,
          EditorView.lineWrapping,
          lockRef.current.of([EditorState.readOnly.of(false), EditorView.editable.of(true)]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changeRef.current(update.state.doc.toString())
          }),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // o documento inicial vem do cenário; recriar a view a cada tecla não é desejado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } })
    }
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: lockRef.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    })
  }, [readOnly])

  useEffect(() => {
    const view = viewRef.current
    if (!view || focusSeq === 0 || !focusLine) return
    const line = Math.min(Math.max(1, Math.floor(focusLine.line)), view.state.doc.lines)
    const info = view.state.doc.line(line)
    view.dispatch({ selection: { anchor: info.from }, scrollIntoView: true })
    view.focus()
    // só o pedido novo reposiciona: re-render por digitação não move o cursor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSeq])

  return <div className="editor-host" ref={hostRef} />
}
