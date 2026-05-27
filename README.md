# Brew Mapper

A fully offline US brewery visit tracker. Click states to see breweries, mark them as visited, and watch your map fill in.

## Live Demo

Try it at [chrisjws.github.io/brew-mapper](https://chrisjws.github.io/brew-mapper)

## How to Run

### Option 1: Just Open It (No Setup Required)

1. Download or clone this repository
2. Open the `docs/index.html` file in any web browser (double-click it)
3. That's it — the app runs entirely in your browser

Your data is saved automatically in your browser's local storage. Use **Export CSV** to back up your progress, and **Import CSV** to restore it later or move to another device.

### Option 2: Docker

```bash
docker compose up -d --build
```

Open http://localhost:8080 in your browser.

To stop:
```bash
docker compose down
```

## Saving Your Progress

Your visits are stored in browser local storage. This means:

- It persists between sessions in the same browser
- It can be lost if you clear browser data

**To back up or transfer your data:**
1. Click **Export CSV** (top-left) — downloads a file with all your breweries and visit status
2. To restore: click **Import CSV** and select your exported file

This is the recommended way to persist your data long-term.

## How to Use

- **Click any state** to open the detail panel showing its breweries
- **Mark Visited** to check off a brewery — the state turns green once any brewery is visited
- **Add Location** to add your own breweries beyond the pre-loaded list
- **Hover 5+ seconds** on a state to see a quick brewery list tooltip
- **Scroll/pinch to zoom** — state abbreviations become full names when zoomed in
- **Export/Import CSV** buttons in the top-left for backup and restore

## What's Included

Each state is pre-loaded with 3-10 notable breweries that are:
- Native to that state (not chains or offshoots)
- Physically located there with active brewing equipment on-site
- Currently producing beer

You can add, remove, or mark any of them as visited.
