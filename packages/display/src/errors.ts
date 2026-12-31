export type LinkProblem =
  // The connection ended, or the display does not answer.
  | 'closed'
  // Its firmware or this app is too old for the other.
  | 'version'
  | 'protocol'
  // Wrong digits.
  | 'code'
  // It does not show any digits now: they ran out, or somebody touched it.
  | 'expired'
  // Too many wrong digits. It shows no new ones for a while.
  | 'blocked'
  | 'busy'
  // It says that it is a display of this account but cannot prove it.
  | 'fake'
  // What was asked for did not work out: the network refused, or nothing could be stored.
  | 'rejected'
  | 'storage'
  | 'invalid';
export class LinkError extends Error {
  constructor(readonly code: LinkProblem) {
    super(code);
  }
}
