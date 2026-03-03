import axios from "axios";

export async function callOllama(prompt: string) {
  const response = await axios.post(
    "http://localhost:11434/api/chat",
    {
      model: "qwen2.5-coder:7b",
      messages: [
        { role: "user", content: prompt }
      ],
      stream: false
    }
  );

  return response.data.message.content;
}