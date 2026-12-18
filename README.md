# Synapse – Adaptive AI Tutor

> A multi-modal, adaptive AI tutoring platform that combines GraphRAG retrieval, streaming LLM explanations, adaptive assessments, voice I/O and a step-by-step concept animation engine. It ships as a React frontend on a FastAPI backend.

**The problem it solves:** most learning platforms give every student the same content, whatever their pace or missing prerequisites. Synapse runs a diagnostic assessment to find each learner's knowledge gaps, then adapts its explanations to their level (Beginner / Intermediate / Expert) and chosen explain mode. It grounds answers in textbook content through a knowledge-graph-expanded retrieval pipeline and shows concepts visually, frame by frame.

Built as a team project for **Gen AI Hackathon 2026 (Team A2)**.

**[Project site](https://simran-kalkeri.github.io/synapse-ai-tutor/)**: try the diagnostic's scoring and gap rules, and step through Visual Engine frames, in your browser.

![Version](https://img.shields.io/badge/version-2.0.0-blue)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Groq](https://img.shields.io/badge/LLM-Groq-F55036)
![FAISS](https://img.shields.io/badge/Vector%20Search-FAISS-0467DF)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

---

## Table of Contents

- [Features](#features)
- [Demo / Screenshots](#demo--screenshots)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Installation & Setup](#installation--setup)
- [Usage](#usage)
- [API Documentation](#api-documentation)
- [Testing](#testing)
- [Deployment](#deployment)
- [Contributing](#contributing)
- [Roadmap / Future Improvements](#roadmap--future-improvements)
- [License](#license)
- [Contact / Author](#contact--author)

---

## Features

### Learning experience
- **Adaptive tutoring (SSE streaming):** `POST /api/v1/tutor/explain` streams a structured explanation token by token as the model writes it, built from GraphRAG passages and tuned to the learner's assessed level, knowledge gaps, weak and strong topics, recent mistakes and conversation history.
- **Six explain modes:** `eli5` · `high_school` · `college` · `researcher` · `exam` · `interview`.
- **Adaptive assessment:** 15-question diagnostics (5 Easy / 5 Intermediate / 5 Hard) drawn from a question bank (`manus-dataset.jsonl`). They score proficiency, update mastery and surface knowledge gaps.
- **Agentic tutor:** `POST /api/v1/agent/tutor` plans its steps from the question, always retrieving first and then adding an analogy, quiz, summary or prerequisite check as needed. Its final answer uses the same adaptive prompt and streams token by token, followed by its sources and the model that wrote it. The React tutor page uses this route.
- **Visual Engine:** step-by-step animation frames (base64 PNGs) for neural networks, transformers, binary search, linked lists, recursion and the RAG pipeline. The topic is classified by the LLM, with a lookup-table fallback.
- **Voice layer:** speech-to-text with Faster-Whisper (local, int8 on CPU), and text-to-speech with gTTS, with optional ElevenLabs.
- **Study tools:** AI-generated notes, per-topic learning roadmaps with step completion, an interactive knowledge-graph explorer, a whiteboard whose **Ask AI** panel checks the text written on the board, study sessions, goals and streaks.
- **Spaced repetition:** an SM-2 review queue (`/api/v1/revision`).
- **AI mentor:** a personalized daily brief, learning goals and thumbs up/down feedback (`/api/v1/mentor`).
- **Curriculum:** Neural Networks, CNNs, RNNs, Transformers, LLMs, Prompt Engineering, Generative AI Fundamentals, GANs, Diffusion Models, Fine-Tuning and RAG.

### AI / retrieval core
- **GraphRAG:** knowledge-graph (NetworkX) query expansion before FAISS vector search, then reranking.
- **One retrieval pipeline:** every route (tutor, agent, chat, search) retrieves through `RAGPipeline` (`synapse_ai_tutor/backend/rag.py`), GraphRAG first with plain vector search as the fallback. Chat replies list the passages they drew on (`synapse_ai_tutor/ai/rag/citation_generator.py`).
- **One LLM client:** every model call goes through `synapse_ai_tutor/backend/llm_client.py`; `ai.llm` re-exports it.
- **Embeddings:** `BAAI/bge-large-en-v1.5` (sentence-transformers). Chunks are 800 characters with 150 overlap, top-k 5, and are cached so the FAISS index is only built once.
- **Multi-provider LLM routing:** Groq (`llama-3.3-70b-versatile`) is the primary provider, with NVIDIA NIM (`nvidia/nemotron-3-ultra-550b-a55b`, OpenAI-compatible) and Ollama (local) as alternatives. Learners pick one in the tutor (`GET /api/v1/tutor/providers` lists those configured); if it fails before answering, the next one takes over, and each answer says which model wrote it. A router (`synapse_ai_tutor/ai/llm/router.py`) picks the model for each question: short factual questions go to Llama 3.1 8B, code, maths and conceptual ones to Llama 3.3 70B, and research-style ones to NVIDIA NIM when no provider is chosen and NIM is configured. If the routed model fails, the default one answers.
- **Response quality checks:** `/api/v1/eval/measure` gives a lightweight RAGAS-style groundedness / faithfulness / retrieval-precision score. `/api/v1/eval/stats` reports satisfaction ratings.

### Platform
- **JWT auth** (`python-jose`, HS256) with access and refresh tokens and bcrypt password hashing. Users and refresh tokens are persisted to JSON with atomic writes. Google OAuth endpoints are also included.
- **Guardrails:** a prompt-injection filter middleware on JSON request bodies, a sliding-window rate limiter on login and registration, and a 4,000-character question cap on the agent route.
- **Observability:** structlog logging, an `X-Process-Time` header, and a `/health` endpoint that reports RAG and knowledge-graph readiness.
- **Zero-config storage:** JSON files under `synapse_ai_tutor/data/` by default. A PostgreSQL + Redis overlay with SQLAlchemy models and Alembic migrations is available.
- **Modern frontend:** React 19 + TypeScript + Vite, Tailwind CSS v4, Zustand, TanStack Query, React Router v7, Framer Motion, D3 and Recharts.

## Demo / Screenshots

> No hosted demo yet. Add a link and UI screenshots (Dashboard, Tutor, Visual Engine, Knowledge Graph) here, for example under `assets/screenshots/`.

**System architecture**

![Synapse architecture](assets/architecture.jpg)

More diagrams: [high-level](synapse_ai_tutor/synapse_architecture_highlevel.png) · [low-level](synapse_ai_tutor/synapse_architecture_lowlevel.png) · [v2](synapse_ai_tutor/synapse_architecture_v2.png) · [Excalidraw source](docs/architecture.excalidraw.md). There is a codebase walkthrough in [docs/codebase_summary.md](docs/codebase_summary.md).

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, TanStack React Query, React Router v7, Axios + SSE client, Framer Motion, D3, Recharts, react-markdown, Lucide icons |
| **Backend** | FastAPI, Uvicorn, Pydantic v2 / pydantic-settings, python-jose (JWT), bcrypt, structlog, Authlib (Google OAuth) |
| **ML / AI** | Groq SDK, OpenAI SDK (NVIDIA NIM), Ollama; sentence-transformers (`BAAI/bge-large-en-v1.5`), FAISS, NetworkX, PyMuPDF; Faster-Whisper, gTTS, ElevenLabs (optional); matplotlib + Pillow (Visual Engine) |
| **Database** | JSON file storage (default); optional PostgreSQL 16 + Redis 7 with SQLAlchemy (async) and Alembic |
| **Tools & DevOps** | Docker, Docker Compose (with an optional `production` profile adding Nginx), PowerShell dev launcher, oxlint |

## Project Structure

```text
synapse-ai-tutor/
├── frontend/                  # React 19 + Vite app
│   └── src/
│       ├── features/          # Pages: dashboard, tutor, assessment, learn, graph, notes,
│       │                      #   roadmap, profile, whiteboard, concepts, visualize, study, auth
│       ├── components/        # App shell, sidebar, UI states
│       ├── lib/               # api.ts (Axios client), sse.ts (streaming)
│       ├── store/             # Zustand auth + UI stores
│       └── router/            # Route guards
├── backend/                   # FastAPI REST + SSE API
│   ├── main.py                # App factory, lifespan (loads RAG + knowledge graph), middleware
│   ├── api/v1/                # Routers: auth, tutor, assessment, agent, revision, mentor,
│   │                          #   evaluation, visualize + chat/memory/rag/graph/voice/notes/
│   │                          #   roadmap/dashboard/study (routers.py)
│   ├── schemas/               # Pydantic v2 request/response models
│   ├── dependencies.py        # JWT auth + RAG / graph dependency injection
│   ├── tests/                 # pytest auth tests
│   ├── Dockerfile
│   └── .env.example
├── synapse_ai_tutor/          # AI core (also the original Streamlit MVP, see LEGACY.md)
│   ├── backend/               # RAG, GraphRAG, knowledge graph, assessment, LLM client,
│   │                          #   student memory, notes, roadmap, STT/TTS
│   ├── ai/                    # model router, citation generator, answer evaluator
│   ├── config/settings.py     # Central settings (pydantic-settings)
│   ├── storage/               # JSON store, SQLAlchemy models, Alembic migrations, PG repos
│   ├── services/              # Auth + memory services
│   ├── views/, ui/, app.py    # Legacy Streamlit UI
│   └── data/                  # JSON persistence, question bank, sample user docs
├── visual_engine/             # Concept animation engine (matplotlib + Pillow), router + visualizers
├── nginx/nginx.conf           # Reverse proxy for the production profile
├── docker-compose.yml         # Backend (JSON storage) + optional Nginx
├── docker-compose.pg.yml      # PostgreSQL + Redis overlay
├── start-dev.ps1              # Windows launcher for backend + frontend
├── assets/, docs/             # Architecture diagram and docs
└── *.pdf                      # Source textbooks for the RAG corpus
```

## Installation & Setup

### Prerequisites

- **Python 3.12** (the backend Docker image uses `python:3.12-slim`)
- **Node.js 22.22+ or 24** and npm (Vite builds on 20.19+, but the frontend tests' jsdom needs 22.22+)
- **ffmpeg** (for voice features; `imageio-ffmpeg` bundles a binary as a fallback)
- A **Groq API key** for live LLM responses ([console.groq.com](https://console.groq.com))

### 1. Clone

```bash
git clone https://github.com/simran-kalkeri/synapse-ai-tutor.git
cd synapse-ai-tutor
```

### 2. Backend

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate

pip install -r backend/requirements.txt
pip install -r synapse_ai_tutor/requirements.txt   # AI core extras (also installed by the Dockerfile)
pip install -r visual_engine/requirements.txt      # Needed for /api/v1/visualize

cp backend/.env.example backend/.env               # then fill in your values
```

### 3. RAG corpus (first run)

The RAG pipeline indexes every PDF in `synapse_ai_tutor/data/books/` (git-ignored). Copy the textbooks from the repo root, or add your own:

```bash
mkdir -p synapse_ai_tutor/data/books
cp *.pdf synapse_ai_tutor/data/books/
```

Then generate the concept map the search uses to widen questions (also git-ignored). Without it, search falls back to the plain question:

```bash
python synapse_ai_tutor/scripts/generate_knowledge_graph.py
```

The first start chunks the PDFs, generates embeddings and builds the FAISS index. Later starts load the cache. Set `SKIP_RAG_INIT=1` to start the API without the RAG pipeline.

### 4. Frontend

```bash
cd frontend
npm install
```

### Environment variables

Defined in `backend/.env.example` and `synapse_ai_tutor/config/settings.py`. Names only; never commit real values.

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY`, `GROQ_MODEL` | Primary LLM provider |
| `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `NVIDIA_BASE_URL` | Optional NVIDIA NIM provider |
| `OLLAMA_ENABLED`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Optional local Ollama fallback |
| `JWT_SECRET_KEY` | JWT signing key (set a long random value) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Optional Google OAuth |
| `ELEVENLABS_ENABLED`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Optional premium TTS |
| `VOICE_MODE`, `WHISPER_MODEL_SIZE`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, `GROQ_STT_MODEL` | Voice settings |
| `DATABASE_URL`, `DATABASE_URL_SYNC`, `REDIS_URL` | Only for the PostgreSQL/Redis overlay |
| `APP_ENV`, `LOG_LEVEL`, `BACKEND_PORT`, `SKIP_RAG_INIT` | App settings |
| `VITE_API_URL` | Frontend API base URL (default `http://localhost:8000`) |

### Run locally

**Windows (one command):**

```powershell
.\start-dev.ps1              # flags: -BackendOnly, -FrontendOnly, -WithDocker
```

**Manual:**

```bash
# Terminal 1: backend
cd backend
uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# Terminal 2: frontend
cd frontend
npm run dev
```

Open `http://localhost:5173`. API docs are at `http://localhost:8000/docs`.

## Usage

1. **Sign in.** On first run the backend seeds demo accounts (`demo`, `student`, `admin`) if `synapse_ai_tutor/data/users.json` doesn't exist (see `_make_demo_users()` in `backend/api/v1/auth.py`). You can also create your own account with `POST /api/v1/auth/register`.
2. **Pick a topic** on the Learn page and take the 15-question **assessment** to set your level and find your gaps.
3. Ask questions in the **Tutor**, choosing an explain mode. Answers stream in with sources.
4. Explore the **Knowledge Graph**, generate **Notes**, follow the **Roadmap**, and open **Visualize** for animated walkthroughs.
5. Track mastery, streaks and goals on the **Dashboard**.

Legacy Streamlit UI (for quick backend testing):

```bash
cd synapse_ai_tutor
streamlit run app.py
```

## API Documentation

Interactive docs: **Swagger UI** at `http://localhost:8000/docs`, **ReDoc** at `http://localhost:8000/redoc`. All routes are under `/api/v1`, and all except auth require `Authorization: Bearer <access_token>`.

### Endpoint groups

| Group | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `GET /auth/google`, `GET /auth/google/callback` |
| Tutor | `POST /tutor/explain` (SSE), `GET /tutor/topics`, `POST /tutor/topics/select` |
| Agent | `POST /agent/tutor` (multi-step agentic tutor) |
| Assessment | `GET /assessment/start/{topic}`, `POST /assessment/submit`, `GET /assessment/history`, `GET /assessment/history/{topic}` |
| Chat & Memory | `GET/DELETE /chat/history/{topic}`, `POST /chat/message`, `GET /memory/profile`, `GET /memory/gaps/{topic}`, `GET /memory/mastery`, `PATCH /memory/preferences` |
| RAG & Graph | `POST /rag/upload`, `POST /rag/search`, `GET /rag/status`, `GET /graph/data`, `GET /graph/expand`, `GET /graph/path` |
| Voice | `POST /voice/tts`, `POST /voice/stt`, `GET /voice/voices`, `GET /voice/status` |
| Notes & Roadmap | `GET /notes/`, `GET/DELETE /notes/{topic}`, `POST /notes/generate`, `GET /roadmap/{topic}`, `POST /roadmap/{topic}/step/{step_name}/complete` |
| Dashboard & Study | `GET /dashboard/stats`, `GET /dashboard/streak`, `GET /dashboard/analytics`, `GET/POST /dashboard/goals`, `PATCH/DELETE /dashboard/goals/{goal_id}`, `POST /study/start`, `POST /study/end` |
| Revision (SM-2) | `GET /revision/due`, `POST /revision/schedule`, `POST /revision/complete`, `GET /revision/stats` |
| Mentor | `GET /mentor/daily-brief`, `GET/POST /mentor/goals`, `PATCH/DELETE /mentor/goals/{goal_id}`, `POST /mentor/feedback` |
| Evaluation | `GET /eval/stats`, `GET /eval/rag-quality`, `POST /eval/measure` |
| Visual Engine | `POST /visualize`, `GET /visualize/topics` |
| System | `GET /health` |

### Examples

**Login**

```http
POST /api/v1/auth/login
Content-Type: application/json

{ "username": "demo", "password": "<password>" }
```

```json
{ "access_token": "<jwt>", "refresh_token": "<jwt>", "token_type": "bearer", "expires_in": 900 }
```

Invalid credentials return `401`, and too many attempts return `429`.

**Adaptive explanation (Server-Sent Events)**

```http
POST /api/v1/tutor/explain
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "topic": "Transformers",
  "question": "How does self-attention work?",
  "level": "Intermediate",
  "explain_mode": "college",
  "provider": null
}
```

```text
data: {"type": "chunk", "content": "Self-attention lets each token ..."}
data: {"type": "sources", "sources": [{"source": "<book>.pdf", "page": 42, "text": "..."}]}
data: {"type": "metadata", "metadata": {"llm_available": true, "fallback_used": false, "topic": "Transformers", "level": "Intermediate", "provider": "groq", "model": "llama-3.3-70b-versatile"}}
data: {"type": "done"}
```

**Start and submit an assessment**

```http
GET /api/v1/assessment/start/Transformers
```

```json
{
  "session_id": "uuid",
  "topic": "Transformers",
  "questions": [{ "id": 0, "question": "...", "options": ["...", "..."], "difficulty": "easy", "topic": "Transformers" }],
  "total_questions": 15
}
```

```http
POST /api/v1/assessment/submit
{ "session_id": "uuid", "topic": "Transformers", "answers": [{ "question_id": 0, "selected_option": 2 }] }
```

The response is an `AssessmentResult`: `topic`, `score`, `max_score`, `percentage`, `level`, `mastery`, `knowledge_gaps`, `correct`, `total`, `mistakes`.

**Visualize a concept**

```http
POST /api/v1/visualize
{ "topic": "binary search", "level": "intermediate", "params": { "values": [1, 3, 5, 7, 9] } }
```

```json
{
  "topic": "binary search",
  "canonical_type": "binary_search",
  "frames": [{ "index": 0, "caption": "Step 1", "image_b64": "<base64 PNG>" }],
  "total_frames": 6
}
```

**Health**

```json
GET /health
{ "status": "ok", "version": "1.0.0",
  "subsystems": { "rag_pipeline": { "ready": true, "chunks": 1234 },
                  "knowledge_graph": { "ready": true, "nodes": 120, "edges": 300 } } }
```

(Counts in the examples are illustrative.)

## Testing

Both suites run on every push and pull request (`.github/workflows/tests.yml`).

Backend tests live in `tests/`. They need no database, API key or search index; the model and the search index are replaced with scripted stand-ins. They cover:

- token streaming (each piece reaches the client before the model finishes), provider choice and fallback, and model routing by question type
- the tutor, agent and chat routes: GraphRAG passages, the learner's level and gaps, explain modes, sources and citations, saved conversation
- that there is one LLM client and one retrieval pipeline, and the NVIDIA NIM call
- the whiteboard's Ask AI endpoint and the provider list
- assessment saving, RAG search, notes, roadmaps and the dashboard's recent activity
- the Visual Engine's frames

```bash
pip install -r tests/requirements.txt
pytest tests
```

Frontend tests use Vitest and Testing Library. They cover the streaming client, the tutor page (model picker, the request it sends, streamed answers and the "Answered by" line), the whiteboard's Ask AI panel (including the order notes are read in) and the assessment flow:

```bash
cd frontend
npm test
```

Login tests live in `backend/tests/` (success and failure via FastAPI's `TestClient`):

```bash
pytest backend/tests
```

> `backend/` and `synapse_ai_tutor/backend/` are both packages named `backend`, so imports may need `PYTHONPATH` adjustments. `test_login_success` also assumes a demo password that may not match your seeded users.

Frontend lint and type-check:

```bash
cd frontend
npm run lint     # oxlint
npm run build    # tsc -b && vite build
```

**Manual check:** start the backend, open `http://localhost:8000/health` (RAG and knowledge graph should report `ready`), then sign in at `http://localhost:5173`, take an assessment and ask the tutor a question.

## Deployment

**Docker Compose, backend with JSON storage:**

```bash
docker-compose up --build -d
```

The backend is served at `http://localhost:8000`, and `synapse_ai_tutor/data` is mounted as a volume. To serve the built React app through Nginx on port 80, build the frontend first and enable the production profile:

```bash
cd frontend && npm run build && cd ..
docker-compose --profile production up --build -d
```

**With PostgreSQL + Redis (optional):**

```bash
docker-compose -f docker-compose.yml -f docker-compose.pg.yml up --build -d
```

> Run `alembic upgrade head` first. The Celery worker is stubbed (`workers/celery_app.py` is not implemented yet), so it is commented out in the overlay.

Pass `JWT_SECRET_KEY`, `GROQ_API_KEY` and the other variables through your shell or a `.env` file next to the compose file.

## Contributing

1. Fork the repository and create a branch: `git checkout -b feature/your-feature`.
2. Keep AI logic in `synapse_ai_tutor/` and HTTP concerns in `backend/api/v1/`. Add Pydantic schemas for new endpoints.
3. Run `npm run lint`, `npm test` and `npm run build` for frontend changes and `pytest tests` for backend changes.
4. Never commit `.env` files, API keys or generated data (`faiss_index.bin`, `chunks.pkl`, `data/books/`).
5. Commit with a clear message, push, and open a Pull Request that describes the change and how you tested it.

## Roadmap / Future Improvements

Based on the open items in `improvements.txt`, `docker-compose.pg.yml` and `LEGACY.md`:

- [ ] **PostgreSQL wiring:** activate the SQLAlchemy repositories for users and progress (`PGProgressRepository` is still an empty shell) and merge the duplicate Alembic revisions.
- [ ] **Background worker:** implement `workers/celery_app.py` for TTS, notes and embedding jobs.
- [ ] **Frontend polish:** add token refresh on hydrate and type the API responses.
- [ ] **Broader test coverage:** the voice, mentor, revision and study-session routes, and the React pages beyond the tutor, whiteboard and assessment.
- [ ] **More visuals:** CNN, GAN and diffusion-model visualizers.
- [ ] **Multi-language** voice narration and LLM responses.
- [ ] Retire the legacy Streamlit UI once all its features are available in React.

## License

Distributed under the **MIT License**. See [LICENSE](LICENSE) (© 2026 Team A2, Gen AI Hackathon 2026).

The PDF textbooks in the repo root are third-party works used as the RAG corpus. They are not covered by this license.

## Contact / Author

**Simran Kalkeri**
- GitHub: [@simran-kalkeri](https://github.com/simran-kalkeri)
- LinkedIn: [simran-kalkeri](https://www.linkedin.com/in/simran-kalkeri/)

Built with Team A2. Simran authored the original Streamlit MVP and AI core (initial commit), and [Amaan Ali (@AMAANALI70)](https://github.com/AMAANALI70) led the refactor to the FastAPI + React platform. See all [contributors](https://github.com/simran-kalkeri/synapse-ai-tutor/graphs/contributors).
