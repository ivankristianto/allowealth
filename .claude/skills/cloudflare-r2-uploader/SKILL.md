---
name: cloudflare-r2-uploader
description: Upload local image files to a Cloudflare R2 bucket and update associated Markdown files with their new public URLs. Use when you need to migrate local images to R2 and update documentation links.
---

# Cloudflare R2 Uploader Skill

This skill is designed to help users upload local images to a Cloudflare R2 bucket and update their Markdown documentation to reference the new public URLs instead of local file paths.

## Inputs Provided by User

When activating this skill, ensure you have the following context from the user. If any are missing or ambiguous, ask for clarification:

1. **Source Images Folder:** The directory containing the local images to be uploaded.
2. **Markdown Files:** The specific Markdown file(s) or directory of files that need their image URLs updated.
3. **R2 Details:** The Cloudflare R2 bucket name, the destination path/prefix within the bucket, and the public URL domain corresponding to the bucket.

## Execution Steps

### 1. Verification & Strategy

- Verify the `Source Images Folder` and the `Markdown Files` exist in the local filesystem.
- List the exact files, destination keys, and public URLs as a dry run. Check the images for private data and obtain explicit authorization for that upload before writing to R2.

### 2. File Upload

- Upload the files from the source images folder to the specified Cloudflare R2 bucket.
- This project’s docs screenshots stay in the repository, so do not upload them. Follow the [docs screenshot rules](../../../apps/docs/AGENTS.md#screenshots-and-images). For other images, use the authorized R2 client for that bucket.
- Wait for all uploads to complete and ensure they are successful before proceeding.

### 3. Update Markdown Files

- For each uploaded image, construct its new public URL: `https://<public_domain>/<destination_path>/<filename>`.
- Search the provided `Markdown Files` for every old image path with `rg`.
- Update the Markdown files to replace the local paths with the new R2 public URLs. You can use the `replace` tool, `sed` in `run_shell_command`, or write a small Node/Python script if there are many replacements.
- Open each public HTTPS URL and confirm it serves the expected image. Verify the rendered Markdown shows it with descriptive alt text.

### 4. Finalization

- **CRITICAL:** Do NOT delete, move, or modify the local source images folder after uploading. Leave the local image files exactly as they are. It is up to the user to decide what to do with them.
- Output a concise summary of the operation:
  - List of files uploaded.
  - List of Markdown files updated.
  - Confirmation that the local images were left untouched.
