# CorsiBlocks

A web version of the Corsi block-tapping task, a classic test of visuospatial short-term memory. Works on computers (mouse) and phones/tablets (touch).

- **Demo:** [`demo.html`](https://ralucaa23.github.io/CorsiBlocks/demo.html): the task alone, with your results and response times at the end. Results are saved anonymously.
- **Study version:** `index.html`, used for data collection.

Nine blocks light up one after another; you then tap them in the same order. Sequences start at 2 blocks and grow by one; the test stops after two errors at the same length. Your span is the longest sequence you reproduced correctly.

Board layout and sequences follow Kessels et al. (2000); timing follows eCorsi (Brunetti, Del Gatto & Delogu, 2014).

Plain HTML, CSS and JavaScript, no build step. To run it locally:

```
python -m http.server 8000
```

then open `http://localhost:8000/demo.html`.
