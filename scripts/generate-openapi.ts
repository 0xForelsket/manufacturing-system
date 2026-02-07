import { stringify } from "yaml";
import { buildOpenApiDocument } from "../src/openapi/generator.js";

const document = buildOpenApiDocument();
process.stdout.write(stringify(document));
