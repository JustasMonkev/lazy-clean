# Previews

| Name | Settings | Used by |
| --- | --- | --- |
| main | `config/settings.json` | us, while changing things |
| review | `config/review.json` | the owner and the tablet in the shop |

The review preview stays up all day. The tablet shows it to customers during opening
hours, and nobody in the shop can start it again when it goes away.

Settings are read once, when a preview starts. Menu changes show up without a
restart: the main preview watches `data/menu.json` and tells every open tab. The
review preview keeps a connection to the main one and passes the same message on.
When the main preview goes away it keeps trying until it is back.

Each preview writes to `.preview/<name>.log`.
