/** Private built entry for retained Node evaluations. */
import { openInheritedControlChannel } from '@mice-ai/mice-subprocess/control'
import { runPersistentMain } from './persistent-process.ts'

void runPersistentMain(openInheritedControlChannel(), Number(process.argv[2]), process)
