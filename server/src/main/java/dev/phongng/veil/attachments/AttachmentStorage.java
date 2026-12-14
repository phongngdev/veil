package dev.phongng.veil.attachments;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;

@Component
public class AttachmentStorage {
	private final Path rootDir;
	private final Clock clock;

	public AttachmentStorage(
			@Value("${veil.storage.attachments-dir:./data/attachments}") Path rootDir,
			Clock clock) {
		this.rootDir = rootDir.toAbsolutePath().normalize();
		this.clock = clock;
	}

	public String newStorageKey(UUID attachmentId) {
		LocalDate date = LocalDate.now(clock.withZone(ZoneOffset.UTC));
		return "%04d/%02d/%s".formatted(date.getYear(), date.getMonthValue(), attachmentId);
	}

	public void store(String storageKey, byte[] bytes) {
		Path target = resolveSafe(storageKey);
		try {
			Path parent = target.getParent();
			Files.createDirectories(parent);
			Path temp = Files.createTempFile(parent, "upload-", ".tmp");
			try {
				Files.write(temp, bytes);
				try {
					Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
				}
				catch (AtomicMoveNotSupportedException ex) {
					Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
				}
			}
			finally {
				Files.deleteIfExists(temp);
			}
		}
		catch (IOException ex) {
			throw new UncheckedIOException("Failed to store attachment", ex);
		}
	}

	public Resource loadAsResource(String storageKey) {
		Path target = resolveSafe(storageKey);
		return new FileSystemResource(target);
	}

	public void deleteQuietly(String storageKey) {
		if (storageKey == null || storageKey.isBlank()) {
			return;
		}
		try {
			Path target = resolveSafe(storageKey);
			Files.deleteIfExists(target);
		}
		catch (IOException | IllegalArgumentException ignored) {
		}
	}

	private Path resolveSafe(String storageKey) {
		if (storageKey == null || storageKey.isBlank() || storageKey.contains("..")) {
			throw new IllegalArgumentException("Invalid storage key");
		}
		Path target = rootDir.resolve(storageKey).normalize();
		if (!target.startsWith(rootDir)) {
			throw new IllegalArgumentException("Storage key escapes root directory");
		}
		return target;
	}
}
