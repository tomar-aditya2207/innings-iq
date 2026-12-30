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

<img width="1366" height="768" alt="Screenshot (152)" src="https://github.com/user-attachments/assets/f5101516-bcd3-4ec4-b91d-8b7e52067f3f" />
<img width="1366" height="768" alt="Screenshot (153)" src="https://github.com/user-attachments/assets/9b60c1c3-2f77-4c98-9842-96b138f1714a" />
<img width="1366" height="768" alt="Screenshot (154)" src="https://github.com/user-attachments/assets/bf949a54-b727-48db-afcb-ab51ae4a784d" />
<img width="1366" height="768" alt="Screenshot (155)" src="https://github.com/user-attachments/assets/6cefb467-a794-4f4d-9398-1a332b7d212c" />
<img width="1366" height="768" alt="Screenshot (156)" src="https://github.com/user-attachments/assets/4b8be0cc-0510-4396-abb7-93fb327fee54" />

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
