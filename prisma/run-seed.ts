import { disconnectSeedClient, seedDatabase } from "./seed.js";

async function main(): Promise<void> {
  const seed = await seedDatabase();
  // eslint-disable-next-line no-console
  console.log("Seeded thin-slice dataset", seed);
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectSeedClient();
  });
