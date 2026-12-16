import { Plugin } from "@opencode/plugin";
import { coerceMessages, coerceSession } from "./history/coerce.js";
import { createWelcomeBack } from "./lifecycle.js";

export default Plugin.define({
  id: "welcome-back",
  async setup(ctx) {
    const directory = ctx.location.directory;
    const projectID = ctx.location.project.id;
    const controller = new AbortController();

    const welcomeBack = createWelcomeBack({
      directory,
      projectID,
      options: ctx.options,
      storage: {
        get: (key) => ctx.storage.get(key),
        set: (key, value) => ctx.storage.set(key, value),
        remove: (key) => ctx.storage.remove(key),
      },
      sessions: {
        list: async (input) => {
          const page = await ctx.session.list({
            limit: input.limit,
            order: input.order,
            directory: input.directory ?? directory,
            project: projectID,
          });
          const data = page.data
            .map((session) => coerceSession(session))
            .filter((session) => session !== null);
          return { data };
        },
        messages: async (sessionID) => {
          const messages = await ctx.session.context({ sessionID });
          return coerceMessages(messages);
        },
        get: async (sessionID) => {
          const session = await ctx.session.get({ sessionID });
          return coerceSession(session) ?? { id: sessionID };
        },
      },
      show: async ({ sessionID, text, description, metadata }) => {
        await ctx.session.synthetic({
          sessionID,
          text,
          ...(description ? { description } : {}),
          ...(metadata ? { metadata } : {}),
          delivery: "queue",
          resume: false,
        });
      },
      log: (message) => console.log(`[welcome-back] ${message}`),
      onError: (error) => console.error("[welcome-back]", error),
    });

    const commandRegistration = await ctx.command.transform((editor) => {
      editor.add({
        name: "welcome-back",
        description: "Show where you left off after an inactivity gap",
        execute: async ({ sessionID, prompt }) => {
          const detailed = /(?:^|\s)(?:detailed|--detailed|-d)(?:\s|$)/i.test(prompt.text);
          await welcomeBack.showManualReport({ sessionID, detailed });
        },
      });
    });

    const promptRegistration = await ctx.session.hook("prompt", async (event) => {
      await welcomeBack.handlePrompt({ sessionID: event.sessionID });
    });

    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.created", "session.status"],
          signal: controller.signal,
        })) {
          if (event.type === "session.created") {
            await welcomeBack.handleSessionStart({
              sessionID: event.data.sessionID,
              ...(event.data.parentID ? { parentID: event.data.parentID } : {}),
            });
          } else if (event.type === "session.status" && event.data.status.type === "idle") {
            await welcomeBack.handleIdle({ sessionID: event.data.sessionID });
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) console.error("[welcome-back] event stream stopped", error);
      }
    })();

    return async () => {
      controller.abort();
      await promptRegistration.dispose();
      await commandRegistration.dispose();
    };
  },
});
