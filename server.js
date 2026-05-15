const express = require("express");
const mongoose = require("mongoose");
const { OpenAI } = require("openai");
const {
  Pinecone,
} = require("@pinecone-database/pinecone");
const path = require("path");

require("dotenv").config();

const app = express();

app.use(express.json());
app.use(express.static("public"));


const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY,
});

const pineconeIndexName =
  process.env.PINECONE_INDEX || "last";

const index = pinecone.index(
  pineconeIndexName
);

// ─────────────────────────────────────────────────────────────
// MongoDB Schemas
// ─────────────────────────────────────────────────────────────

// Documents
const documentSchema = new mongoose.Schema({
  text: String,

  source: String,

  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const Document = mongoose.model(
  "Document",
  documentSchema
);

// Chat History
const chatSchema = new mongoose.Schema({
  sessionId: String,

  role: String,

  content: String,

  sources: [String],

  timestamp: {
    type: Date,
    default: Date.now,
  },
});

const Chat = mongoose.model(
  "Chat",
  chatSchema
);

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

// Create embedding
async function getEmbedding(text) {
  const response =
    await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text,
    });

  return response.data[0].embedding;
}

// Validate Pinecone
async function validatePineconeIndex() {
  try {
    const stats =
      await index.describeIndexStats();

    console.log(
      `✅ Pinecone index ready: ${pineconeIndexName}`
    );

    console.log(
      `📦 Total vectors: ${
        stats.totalRecordCount || 0
      }`
    );
  } catch (err) {
    console.error(
      "❌ Pinecone Error:",
      err.message
    );

    throw err;
  }
}

// ─────────────────────────────────────────────────────────────
// Retrieve Relevant Chunks
// ─────────────────────────────────────────────────────────────

async function retrieveRelevantChunks(
  query,
  topK = 10
) {
  // 1. Create embedding for user query
  const queryEmbedding =
    await getEmbedding(query);

  // 2. Search Pinecone
  const searchResults = await index.query({
    vector: queryEmbedding,

    topK,

    includeMetadata: true,
  });

  // DEBUG
  console.log(
    "📦 Pinecone Results:",
    JSON.stringify(
      searchResults.matches,
      null,
      2
    )
  );

  const validMatches =
    searchResults.matches.filter(
      (match) =>
        match.metadata &&
        match.metadata.text &&
        match.score > 0.05
    );

  return {
    chunks: validMatches.map((match) => ({
      text: match.metadata.text,

      source:
        match.metadata.source ||
        "Unknown",
    })),

    scores: validMatches.map(
      (match) => match.score
    ),
  };
}

// ─────────────────────────────────────────────────────────────
// Generate AI Answer
// ─────────────────────────────────────────────────────────────
async function generateAnswer(
  query,
  context,
  sessionId
) {
  const history = await Chat.find({
    sessionId,
  })
    .sort({ timestamp: -1 })
    .limit(6);

  const pastMessages = history
    .reverse()
    .map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

  const systemPrompt = `
You are a professional AI assistant.

You MUST answer using the provided context.

The context comes from a retrieved knowledge base.

If relevant information exists in the context,
answer naturally and helpfully.

Do NOT say the information is missing
unless the context is completely unrelated.

Context:
${context}

Rules:
- Be accurate
- Be concise
- Use the retrieved context
- Do not hallucinate
- Prefer direct answers
`;

  const response =
    await openai.chat.completions.create({
      model: "gpt-4o-mini",

      messages: [
        {
          role: "system",
          content: systemPrompt,
        },

        ...pastMessages,

        {
          role: "user",
          content: query,
        },
      ],

      temperature: 0.2,

      max_tokens: 500,
    });

  return response.choices[0].message.content;
}
// ─────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────

// Home
app.get("/", (req, res) => {
  res.sendFile(
    path.join(
      __dirname,
      "public",
      "index.html"
    )
  );
});

// ─────────────────────────────────────────────────────────────
// Add document مباشرة إلى MongoDB + Pinecone
// ─────────────────────────────────────────────────────────────

app.post(
  "/api/documents",
  async (req, res) => {
    try {
      const { text, source } = req.body;

      if (!text) {
        return res.status(400).json({
          error: "Text is required",
        });
      }

      // Save in MongoDB
      const doc =
        await Document.create({
          text,

          source:
            source || "Unknown",
        });

      // Create embedding
      const embedding =
        await getEmbedding(text);

      // Save directly to Pinecone
      await index.upsert([
        {
          id: doc._id.toString(),

          values: embedding,

          metadata: {
            text,

            source:
              source || "Unknown",
          },
        },
      ]);

      console.log(
        `✅ Document added to Pinecone: ${doc._id}`
      );

      res.json({
        success: true,

        document: doc,
      });
    } catch (err) {
      console.error(
        "❌ Document Error:",
        err
      );

      res.status(500).json({
        error: err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// Clear Pinecone Index
// ─────────────────────────────────────────────────────────────

app.delete(
  "/api/clear-index",
  async (req, res) => {
    try {
      await index.deleteAll();

      console.log(
        "🗑️ Pinecone index cleared"
      );

      res.json({
        success: true,

        message:
          "Pinecone index cleared successfully",
      });
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// Chat Endpoint
// ─────────────────────────────────────────────────────────────

app.post("/api/chat", async (req, res) => {
  try {
    const {
      message,

      sessionId = "default",
    } = req.body;

    if (!message) {
      return res.status(400).json({
        error: "Message required",
      });
    }

    // Retrieve relevant chunks
    const { chunks, scores } =
      await retrieveRelevantChunks(
        message
      );

    // Build context
    const context = chunks
      .map(
        (chunk) =>
          `[${chunk.source}]\n${chunk.text}`
      )
      .join("\n\n");

    const sources = [
      ...new Set(
        chunks.map(
          (chunk) => chunk.source
        )
      ),
    ];

    console.log(
      "📄 Context Sent To GPT:\n",
      context
    );

    // Generate answer
    const answer =
      await generateAnswer(
        message,
        context,
        sessionId
      );

    // Save user message
    await Chat.create({
      sessionId,

      role: "user",

      content: message,

      sources: [],
    });

    // Save assistant response
    await Chat.create({
      sessionId,

      role: "assistant",

      content: answer,

      sources,
    });

    res.json({
      answer,

      sources,

      scores: scores.map(
        (score) =>
          Math.round(score * 100) / 100
      ),

      chunksUsed: chunks.length,
    });
  } catch (err) {
    console.error(
      "❌ Chat Error:",
      err
    );

    res.status(500).json({
      error: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────
// Chat History
// ─────────────────────────────────────────────────────────────

app.get(
  "/api/history/:sessionId",
  async (req, res) => {
    try {
      const messages =
        await Chat.find({
          sessionId:
            req.params.sessionId,
        })
          .sort({ timestamp: 1 })
          .limit(50);

      res.json(messages);
    } catch (err) {
      res.status(500).json({
        error: err.message,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────
// Status Endpoint
// ─────────────────────────────────────────────────────────────

app.get("/api/status", async (req, res) => {
  try {
    const mongoStatus =
      mongoose.connection.readyState ===
      1
        ? "connected"
        : "disconnected";

    const docsCount =
      await Document.countDocuments();

    const stats =
      await index.describeIndexStats();

    res.json({
      mongodb: mongoStatus,

      documents: docsCount,

      pinecone_vectors:
        stats.totalRecordCount || 0,

      openai: "configured",
    });
  } catch (err) {
    res.status(500).json({
      error: err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────
// Start Server
// ─────────────────────────────────────────────────────────────

async function start() {
  try {
    await mongoose.connect(
      process.env.MONGODB_URI ||
        "mongodb://localhost:27017/rag-system"
    );

    console.log(
      "✅ MongoDB Connected"
    );

    await validatePineconeIndex();

    app.listen(3000, () => {
      console.log(
        "🚀 Server running at http://localhost:3000"
      );
    });
  } catch (err) {
    console.error(err);
  }
}

start();