# CV RAG Chatbot
> One-page chatbot that answers questions about your CV using RAG — OpenAI + Pinecone + MongoDB + Express

## Stack
| Layer | Tech |
|-------|------|
| Server | Node.js + Express |
| LLM | OpenAI GPT-4o-mini |
| Embeddings | OpenAI text-embedding-3-small |
| Vector DB | Pinecone (cosine similarity) |
| Document DB | MongoDB + Mongoose |
| Frontend | Vanilla HTML/CSS/JS |

## RAG Flow
```
User Query → Embed (OpenAI) → Search (Pinecone) → Fetch Text (MongoDB) → Generate (GPT-4o-mini) → Answer
```

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Set up Pinecone
1. Go to https://app.pinecone.io and create a free account
2. Create an index with these settings:
   - **Name**: `cv-rag`
   - **Dimensions**: `1536`  (matches text-embedding-3-small)
   - **Metric**: `cosine`

### 3. Configure environment
```bash
cp .env.example .env
# Edit .env with your actual API keys
```

### 4. Run
```bash
npm start
# or for dev with auto-reload:
npm run dev
```

### 5. Open browser
```
http://localhost:3000
```

The CV data is **auto-ingested on startup** — 8 chunks embedded into Pinecone + stored in MongoDB.

## Customizing Your CV
Edit the `CV_CHUNKS` array in `server.js` — replace the sample data with your own:
```js
const CV_CHUNKS = [
  { id: "cv-summary",    text: "Your name and summary...", source: "CV Summary" },
  { id: "cv-skills",     text: "Your skills...",           source: "CV Skills" },
  { id: "cv-experience", text: "Your work history...",     source: "CV Experience" },
  // add more chunks...
];
```

## API Endpoints
| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/chat` | Send a message, get RAG-powered answer |
| `POST` | `/api/ingest` | Re-embed and store CV chunks |
| `GET` | `/api/status` | Check MongoDB + Pinecone status |
| `GET` | `/api/history/:sessionId` | Get chat history |

## Project Structure
```
cv-rag-chatbot/
├── server.js          ← Express server + RAG pipeline
├── public/
│   └── index.html     ← One-page frontend UI
├── .env.example       ← Environment template
├── package.json
└── README.md
```
