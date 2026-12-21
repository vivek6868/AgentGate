import { NextResponse } from "next/server";

interface CompleteRequest {
  provider: "openai" | "anthropic";
  apiKey: string;
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
}

export async function POST(request: Request) {
  const body = (await request.json()) as CompleteRequest;
  if (!body.apiKey || !body.provider || !Array.isArray(body.messages)) {
    return NextResponse.json({ error: "provider, apiKey, and messages are required" }, { status: 400 });
  }

  try {
    if (body.provider === "openai") {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${body.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: body.messages,
          temperature: 0,
        }),
      });
      const data = (await response.json()) as {
        error?: { message?: string };
        choices?: Array<{ message?: { content?: string } }>;
      };
      if (!response.ok) {
        return NextResponse.json({ error: data.error?.message ?? "OpenAI request failed" }, { status: 502 });
      }
      return NextResponse.json({ text: data.choices?.[0]?.message?.content ?? "" });
    }

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": body.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-3-5-haiku-latest",
        max_tokens: 400,
        messages: body.messages.filter((message) => message.role !== "system"),
        system: body.messages.find((message) => message.role === "system")?.content,
      }),
    });
    const data = (await response.json()) as {
      error?: { message?: string };
      content?: Array<{ type: string; text?: string }>;
    };
    if (!response.ok) {
      return NextResponse.json({ error: data.error?.message ?? "Anthropic request failed" }, { status: 502 });
    }
    const text = data.content?.filter((block) => block.type === "text").map((block) => block.text ?? "").join("\n") ?? "";
    return NextResponse.json({ text });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Provider request failed" },
      { status: 502 },
    );
  }
}
