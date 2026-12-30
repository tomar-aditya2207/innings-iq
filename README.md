<div align="center">
  <img src="frontend/public/Logo_InningsIQ.png" alt="Innings IQ Logo" width="120" />
  <h1>Innings IQ</h1>
  <p><strong>A live, full-stack cricket scoring web app built for real matches with friends.</strong></p>

  <p>
    <a href="https://innings-iq.vercel.app"><strong>Live Demo »</strong></a>
    ·
    <a href="https://github.com/tomar-aditya2207/innings-iq/issues">Report Bug</a>
  </p>
</div>

---

## About The Project

As a cricket fan, I wanted more than just a college project—I built **Innings IQ** as a practical scoring tool to use during actual matches with friends, keeping stats, rules, and live scores in one place.

### Key Features
* **Custom Match Creation:** Set up two-team matches with synchronized player rosters and selectable match overs.
* **Real-Time Scoring Engine:** Automatic strike rotation on singles, triples, and completed overs.
* **Match Rule Enforcement:**
  * Automatic innings completion at 10 wickets.
  * Post-wicket batter selection popup that locks out dismissed players from returning.
  * Bowling rules preventing consecutive overs with format-scaled bowler over caps.
* **Access Control & Sharing:** Creator-only scoring controls and match termination, read-only viewer links for friends, and a shared site password gate.
* **Stats & Analytics:** Includes tabs for schedule, live scoreboard, scorer console, career stats, and DLS calculations.

---

## Tech Stack

* **Frontend:** React, JavaScript, CSS (`frontend/`)
* **Backend & API:** Serverless APIs (`api/`, `backend/`)
* **Database:** TiDB Cloud (MySQL-compatible SQL database with SSL)
* **Deployment & Hosting:** Vercel (migrated from Render)

---

## Project Structure

```text
innings-iq/
├── api/          # Serverless API endpoints for Vercel
├── backend/      # Backend logic & scoring services
├── frontend/     # React UI, components, and static assets
├── .gitignore
├── package.json
└── vercel.json   # Vercel deployment configuration
