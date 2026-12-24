// The @nestjs/swagger CLI plugin only runs under `nest build`. This applies the
// same transformer to ts-node, so `openapi:export` sees the input DTOs too.
const { compilerOptions } = require('./nest-cli.json');

const { options } = compilerOptions.plugins.find(
  (plugin) => plugin.name === '@nestjs/swagger',
);

require('ts-node').register({
  transformers: (program) => ({
    before: [require('@nestjs/swagger/plugin').before(options, program)],
  }),
});
require('tsconfig-paths/register');
