package dev.phongng.veil.attachments;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.api.ApiProblem;

@Component
public class AttachmentValidator {
	public static final long MAX_IMAGE_BYTES = 10L * 1024 * 1024;
	public static final long MAX_FILE_BYTES = 25L * 1024 * 1024;
	public static final int MAX_IMAGE_DIMENSION = 8192;

	private static final Set<String> TEXT_EXTENSIONS = Set.of(".txt", ".json", ".csv", ".md");

	public record ValidatedAttachment(
			String filename,
			String contentType,
			long sizeBytes,
			boolean image,
			Integer width,
			Integer height,
			byte[] bytes) {}

	public ValidatedAttachment validate(MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw ApiProblem.field("file", "Choose a non-empty file to upload.");
		}
		if (file.getSize() > MAX_FILE_BYTES) {
			throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "attachment_too_large",
					"Attachments must be 25 MiB or smaller.");
		}

		byte[] bytes;
		try {
			bytes = file.getBytes();
		}
		catch (IOException ex) {
			throw ApiProblem.field("file", "Could not read uploaded file.");
		}

		if (bytes.length == 0) {
			throw ApiProblem.field("file", "Choose a non-empty file to upload.");
		}
		if (bytes.length > MAX_FILE_BYTES) {
			throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "attachment_too_large",
					"Attachments must be 25 MiB or smaller.");
		}

		String filename = sanitizeFilename(file.getOriginalFilename());
		String ext = extensionOf(filename);

		if (isPng(bytes)) {
			return validateImage(filename, "image/png", bytes, true);
		}
		if (isJpeg(bytes)) {
			return validateImage(filename, "image/jpeg", bytes, true);
		}
		if (isGif(bytes)) {
			return validateImage(filename, "image/gif", bytes, true);
		}
		if (isWebp(bytes)) {
			return validateWebp(filename, bytes);
		}
		if (isPdf(bytes)) {
			return new ValidatedAttachment(filename, "application/pdf", bytes.length, false, null, null, bytes);
		}
		if (isZip(bytes)) {
			String contentType = switch (ext) {
				case ".docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
				case ".xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
				case ".pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation";
				default -> "application/zip";
			};
			return new ValidatedAttachment(filename, contentType, bytes.length, false, null, null, bytes);
		}
		if (TEXT_EXTENSIONS.contains(ext) && isSafeUtf8Text(bytes)) {
			String contentType = switch (ext) {
				case ".json" -> "application/json";
				case ".csv" -> "text/csv";
				case ".md" -> "text/markdown";
				default -> "text/plain";
			};
			return new ValidatedAttachment(filename, contentType, bytes.length, false, null, null, bytes);
		}

		throw new ApiProblem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported_attachment_type",
				"This file type is not supported.");
	}

	private ValidatedAttachment validateImage(String filename, String contentType, byte[] bytes, boolean decodeWithImageIo) {
		if (bytes.length > MAX_IMAGE_BYTES) {
			throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "attachment_too_large",
					"Images must be 10 MiB or smaller.");
		}
		if (!decodeWithImageIo) {
			return new ValidatedAttachment(filename, contentType, bytes.length, true, null, null, bytes);
		}
		try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
			var readers = ImageIO.getImageReaders(input);
			if (!readers.hasNext()) {
				throw unsupported();
			}
			var reader = readers.next();
			try {
				reader.setInput(input, true, true);
				int width = reader.getWidth(0);
				int height = reader.getHeight(0);
				if (width < 1 || height < 1 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
					throw ApiProblem.field("file", "Image dimensions must be at most 8192 x 8192 pixels.");
				}
				return new ValidatedAttachment(filename, contentType, bytes.length, true, width, height, bytes);
			}
			finally {
				reader.dispose();
			}
		}
		catch (IOException | IllegalArgumentException ex) {
			throw unsupported();
		}
	}

	private ValidatedAttachment validateWebp(String filename, byte[] bytes) {
		if (bytes.length > MAX_IMAGE_BYTES) {
			throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "attachment_too_large",
					"Images must be 10 MiB or smaller.");
		}
		Integer width = null;
		Integer height = null;
		if (bytes.length >= 30 && matchesAscii(bytes, 12, "VP8X")) {
			int w = 1 + ((bytes[24] & 0xFF) | ((bytes[25] & 0xFF) << 8) | ((bytes[26] & 0xFF) << 16));
			int h = 1 + ((bytes[27] & 0xFF) | ((bytes[28] & 0xFF) << 8) | ((bytes[29] & 0xFF) << 16));
			if (w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION) {
				throw ApiProblem.field("file", "Image dimensions must be at most 8192 x 8192 pixels.");
			}
			width = w;
			height = h;
		}
		return new ValidatedAttachment(filename, "image/webp", bytes.length, true, width, height, bytes);
	}

	static String sanitizeFilename(String rawName) {
		if (rawName == null || rawName.isBlank()) {
			return "attachment";
		}
		String base = rawName.replace('\\', '/');
		int slash = base.lastIndexOf('/');
		if (slash >= 0) {
			base = base.substring(slash + 1);
		}
		var sb = new StringBuilder();
		for (int i = 0; i < base.length(); i++) {
			char c = base.charAt(i);
			if (c < 0x20 || c == 0x7F || c == '"' || c == ';') {
				continue;
			}
			sb.append(c);
		}
		String cleaned = sb.toString().strip();
		while (cleaned.startsWith(".")) {
			cleaned = cleaned.substring(1).strip();
		}
		if (cleaned.isEmpty()) {
			return "attachment";
		}
		if (cleaned.length() <= 255) {
			return cleaned;
		}
		String ext = extensionOf(cleaned);
		if (!ext.isEmpty() && ext.length() < 32) {
			return cleaned.substring(0, 255 - ext.length()) + ext;
		}
		return cleaned.substring(0, 255);
	}

	private static String extensionOf(String filename) {
		int dot = filename.lastIndexOf('.');
		if (dot <= 0 || dot == filename.length() - 1) {
			return "";
		}
		return filename.substring(dot).toLowerCase(Locale.ROOT);
	}

	private static boolean isPng(byte[] b) {
		return b.length >= 8
				&& (b[0] & 0xFF) == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47
				&& b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A;
	}

	private static boolean isJpeg(byte[] b) {
		return b.length >= 3
				&& (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF;
	}

	private static boolean isGif(byte[] b) {
		return b.length >= 6 && (matchesAscii(b, 0, "GIF87a") || matchesAscii(b, 0, "GIF89a"));
	}

	private static boolean isWebp(byte[] b) {
		return b.length >= 12 && matchesAscii(b, 0, "RIFF") && matchesAscii(b, 8, "WEBP");
	}

	private static boolean isPdf(byte[] b) {
		return b.length >= 5 && matchesAscii(b, 0, "%PDF-");
	}

	private static boolean isZip(byte[] b) {
		return b.length >= 4 && b[0] == 0x50 && b[1] == 0x4B && b[2] == 0x03 && b[3] == 0x04;
	}

	private static boolean isSafeUtf8Text(byte[] b) {
		for (byte value : b) {
			if (value == 0) {
				return false;
			}
		}
		String decoded;
		try {
			decoded = StandardCharsets.UTF_8.newDecoder()
					.onMalformedInput(CodingErrorAction.REPORT)
					.onUnmappableCharacter(CodingErrorAction.REPORT)
					.decode(ByteBuffer.wrap(b))
					.toString();
		}
		catch (CharacterCodingException ex) {
			return false;
		}
		String head = decoded.stripLeading();
		if (head.startsWith("\uFEFF")) {
			head = head.substring(1).stripLeading();
		}
		String lower = head.substring(0, Math.min(head.length(), 64)).toLowerCase(Locale.ROOT);
		return !lower.startsWith("<html")
				&& !lower.startsWith("<!doctype html")
				&& !lower.startsWith("<script")
				&& !lower.startsWith("<svg");
	}

	private static boolean matchesAscii(byte[] bytes, int offset, String ascii) {
		if (bytes.length < offset + ascii.length()) {
			return false;
		}
		for (int i = 0; i < ascii.length(); i++) {
			if (bytes[offset + i] != (byte) ascii.charAt(i)) {
				return false;
			}
		}
		return true;
	}

	private static ApiProblem unsupported() {
		return new ApiProblem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported_attachment_type",
				"This file type is not supported.");
	}
}
