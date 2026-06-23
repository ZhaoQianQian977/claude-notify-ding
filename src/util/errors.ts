export class ConfigMissingError extends Error {
  constructor() {
    super('claude-notify is not configured. Run `claude-notify init` first.');
    this.name = 'ConfigMissingError';
  }
}
