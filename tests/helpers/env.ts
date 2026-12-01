import { loadEnvFile } from "node:process";
loadEnvFile(".env.test");
process.env.UPLOAD_DIR = "./data/test-uploads";
