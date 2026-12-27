# paperbox

Keeps track of paper documents and the scans that belong to them.

```sh
node src/cli.ts list <box>
node src/cli.ts stats <box>
node src/cli.ts oldest <box> [count]
```

A box is a folder with an `index.json` and one folder per paper:

```
box/
  index.json
  papers/
    p-014/scan.pdf
    p-015/
```

`index.json` holds the title and the date each paper was filed. The scanner puts
`scan.pdf` in place later, so a paper without one is normal.

The papers folder usually sits on the office share. The share drops out, and the
scanner sometimes leaves folders behind that only it may open. A scan that can't
be reached, whatever the reason, counts as no scan: the commands keep going and
pick it up the next time. A broken `index.json` is different and stops the
command.
