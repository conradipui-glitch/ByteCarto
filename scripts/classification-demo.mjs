// Demonstration uses synthetic metadata, not a real drive. JSON is redacted by design.
import { classifySnapshot, exportClassification } from "../src/core/classification.ts";
import { specimen, exampleEntries } from "../tests/classification-fixture.mjs";
console.log(exportClassification(classifySnapshot(specimen(exampleEntries))));
