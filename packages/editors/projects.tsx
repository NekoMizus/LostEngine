import { CacheCopy } from './cache-copy.tsx'
import { Transfer } from './transfer.tsx'
import { Releases } from './releases.tsx'
import { ExtensionManager } from './extensions.tsx'
import { GitView } from './git.tsx'
import { RecoverDraft, SaveHistory, type Diff } from './history.tsx'
import { NewProject } from './new-project.tsx'
import { SharedEdits } from './shared.tsx'
import { useStudio } from '../core/store.ts'

export default function Projects({ close, diff }: { close: () => void; diff: Diff }) {
  const panel = useStudio((s) => s.panel)
  const revision = useStudio((s) => s.project?.revision)
  switch (panel) {
    case 'cacheCopy':
      return <CacheCopy close={close} />
    case 'transfer':
      return <Transfer close={close} />
    case 'releases':
      return <Releases close={close} />
    case 'newProject':
      return <NewProject close={close} />
    case 'history':
      return <SaveHistory diff={diff} />
    case 'git':
      return <GitView />
    case 'recover':
      return <RecoverDraft diff={diff} />
    case 'shared':
      return <SharedEdits close={close} diff={diff} />
    case 'extensions':
      return <ExtensionManager revision={revision!} />
    default:
      return null
  }
}
