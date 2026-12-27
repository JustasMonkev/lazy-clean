export class UsageError extends Error {}

export const USAGE = `usage:
  linklint run [paths...]      check files and folders once (default: .)
  linklint watch [paths...]    check, then check again whenever a file changes
  linklint --stdin             check the files named on standard input

options:
  --ext <list>          file endings to look at (default: md,mdx)
  --format <name>       text or json (default: text)
  --max-errors <n>      stop reporting after n broken links
  --help                show this text
`;
