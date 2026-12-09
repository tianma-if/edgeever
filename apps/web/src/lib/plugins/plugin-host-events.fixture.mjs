export default {
  activate(context) {
    const disposeCreatedNote = context.events.on("note.created", (payload) => {
      if (context.pluginId === "org.edgeever.events") globalThis.edgeeverPluginCreatedNotes.push(payload);
    });
    const disposeUseTemplate = context.commands.register({
      id: "use-template",
      title: "Use template",
      run: async () => { await context.templates.use("template-events", "notebook-1"); },
    });
    const disposeSettings = context.events.on("settings.changed", ({ key }) => {
      globalThis.edgeeverPluginObservedSettings ??= [];
      globalThis.edgeeverPluginObservedSettings.push({ pluginId: context.pluginId, key });
    });
    const disposeNote = context.events.on("note.updated", ({ note }) => {
      globalThis.edgeeverPluginObservedNote = note;
    });
    const disposeTemplate = context.events.on("template.created", ({ template }) => {
      globalThis.edgeeverPluginObservedTemplate = template;
    });
    const disposeResource = context.events.on("resource.updated", ({ resource }) => {
      globalThis.edgeeverPluginObservedResource = resource;
    });
    return () => {
      disposeCreatedNote();
      disposeUseTemplate();
      disposeSettings();
      disposeNote();
      disposeTemplate();
      disposeResource();
    };
  },
};
