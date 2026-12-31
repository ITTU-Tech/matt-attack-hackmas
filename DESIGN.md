# Matt Attack: design

The words and numbers here come from `public/style.css`. If the two differ, the CSS is right.

## 1. Theme

An ugly Christmas sweater that takes your stove seriously. Matt is a real 3D doormat in a sweater that is too much, and the
page is made of the same things: knitting, fairy lights, snow and candy cane. The home, alarm and ending screens are as tacky
as possible. The camera screen is calmer, because someone is reading it with one hand on the way out.

## 2. Colours

| Name | Value | Job |
|---|---|---|
| `--floor` | `#0f3a22` | Fir green, the ground of every screen |
| `--paper` | `#f4ead8` | Everything you read: panels and speech bubbles |
| `--amber` | `#f2b632` | The one main button, the chosen tab, and "show it again" |
| `--green` | `#2f7d3b` | Checked and fine |
| `--red` | `#d3261a` | Something is wrong |
| `--ink` | `#20150c` | Text on light colours, light cable |
| `--cane` | red and cream stripes | Edges only, never behind text |
| Alarm | `#a8180f` | The full screen alarm, always a solid colour |

A state is never shown by colour alone: every item also says it in words.

## 3. Type

- `--stencil` (Impact and close relatives), like the word on a doormat: headings, item names and main buttons.
- `--text` (Trebuchet MS and close relatives), 17 px or more for reading, 13 px only under an item name.
- "Matt Attack", "Nice" and "Naughty" are knitted pictures. Each has real text for screen readers.

## 4. Parts

- **Main button:** amber. On the home screen it is wrapped in candy cane. One on each screen.
- **Other buttons:** cream, or an outline for the ways out ("Stop", "Leave anyway").
- **Speech bubble:** what Matt says is always in a cream bubble next to his face.
- **Item:** a dark plate with one fairy light. Grey is not seen, blinking yellow is looking, green is fine, blinking red is wrong.
  A cream border marks the one to show next.
- **Corners on the camera picture:** they move while he looks, then flash green or red.
- **Panel:** cream, with a knitted cuff on top.
- **Nice list and naughty list:** things are nice or naughty, never the person. What he did not see is "Not checked".

## 5. Layout

One column, 520 px at most, on knitted wallpaper. The first screen shows Matt, his name, the choice and the main button without
scrolling on upright phones (down to 320 x 568) and laptops; a phone held sideways has to scroll. On the camera screen the items are at the top, and everything you tap is at the bottom, near the thumb.

## 6. Depth

No soft shadows and no glow. Depth comes from Matt himself, the knitting, and blocks of colour.

## 7. Do and don't

- Do make decoration from things you find on a Christmas sweater or tree.
- Do keep words on a plain colour. Snow passes behind them.
- Do play "Jingle Bells" badly for the alarm, and well only when everything is on the nice list.
- Don't make fun of the person. Matt is the one who panics.
- Don't say a home is safe. Say what he saw, and when.
- Don't add a second amber button, a gradient, or emoji as icons.

## 8. Sizes and motion

Tested at 320 x 568, 390 x 844, 844 x 390 and 1280 x 800. Buttons are 48 px high or more, text links 44 px. Snow, blinking and
shaking stop when the phone asks for less motion.

## 9. For the next change

Ask: would it be on the sweater? Does it help someone who is late? If only the first is true, it belongs on the home, alarm or
ending screen. Run `python test/browser.py`, then look at the pictures in `tmp/`.
