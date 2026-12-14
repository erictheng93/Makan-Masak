export function loadEnvironment(path = ".env"): void {
  try {
    process.loadEnvFile(path);
  } catch (error) {
    // A service may be configured entirely by its parent process.
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT")
    ) {
      throw error;
    }
  }
}
