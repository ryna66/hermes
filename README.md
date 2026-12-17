# SIH26043 — Societal Innovation Platform

Citizens report local problems, such as broken streetlights or unsafe drinking water. Administrators review reports, merge duplicates and assign them to universities. University teams develop solutions, industry partners provide funding or equipment, and government officials track deployment and impact.

Citizens get updates, can confirm a fix and can report the problem again if it returns. [Follow a sample report](docs/project-guide.md#follow-one-report).

## Prerequisites

Install these tools on **macOS, Windows or Linux**.

- JDK 21 and Maven 3.9 or newer. Set `JAVA_HOME` to your JDK 21 folder and check that `mvn -v` shows Java 21.
- Python 3.11 or newer with `pip` and `venv`. On Windows, use `python` if `py -3` is unavailable. On Ubuntu or Debian, install `python3-venv` if needed.
- Node.js with npm. Use 24.x from 24.15.0, 22.x from 22.22.2, or 26 or newer.

## Run locally

Open **three terminals** in the project folder containing this README. On Windows, use **Command Prompt**. Keep each terminal running while you start the next one.

The demo uses mock AI and an in-memory database. You can run it without Docker, model downloads or API keys.

### Terminal 1 — AI service

**macOS and Linux**

```sh
cd ai-service
python3 -m venv .venv
.venv/bin/python -m pip install -c constraints.txt -e .
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Windows**

```bat
cd ai-service
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -c constraints.txt -e .
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Terminal 2 — Backend on all three systems

```sh
mvn -f core-platform/pom.xml spring-boot:run "-Dspring-boot.run.arguments=--server.address=127.0.0.1 --spring.profiles.active=dev"
```

Wait for `Started PlatformApplication` in this terminal.

### Terminal 3 — Frontend on all three systems

```sh
cd frontend
npm ci
npm run dev -- --port 5173 --strictPort --mode demo
```

On later runs, skip the `venv`, `pip install` and `npm ci` steps unless dependencies change.

## Sign in

Open [http://localhost:5173/login](http://localhost:5173/login). Enter a demo phone number and click **Request OTP**. Copy the latest six-digit code from **Terminal 2** into the browser and click **Verify and log in**.

| Role | Demo phone number |
| --- | --- |
| Citizen | `9000000000` |
| Admin | `9000000001` |
| University | `9000000002` |
| Industry | `9000000003` |
| Government | `9000000004` |

Press **Ctrl+C** in each terminal to stop the app. Stopping the backend clears the demo database. Uploaded files remain on disk.
