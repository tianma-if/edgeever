export const isKnownEmptyFolderDeleteError = (error: unknown) => (
  typeof error === "object"
  && error !== null
  && "code" in error
  && error.code === "resource_folder_not_empty"
);
