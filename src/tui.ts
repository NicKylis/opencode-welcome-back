import { Plugin } from "@opencode/plugin/tui";
import { isReportNotice } from "./report/marker.js";
import { plainReport } from "./report/plain.js";

export default Plugin.define({
  id: "welcome-back.tui",
  setup(ctx) {
    return ctx.data.on("session.inbox.enqueued", (event) => {
      const item = event.data.item;
      if (item.type !== "synthetic") return;
      if (!isReportNotice(item.payload.metadata)) return;
      void ctx.ui.dialog.alert({
        title: "Welcome back",
        message: plainReport(item.payload.text),
      });
    });
  },
});
