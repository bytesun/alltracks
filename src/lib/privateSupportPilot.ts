// No implicit target. Only an explicitly configured Vite development build
// can expose the pilot while backend real-actor verification is blocked.
// Production builds always preserve the existing legacy feedback entry.
export function privateSupportPilotEnabled(dev:boolean,flag:unknown):boolean {
  return dev===true&&flag==='true';
}
