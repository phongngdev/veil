package dev.phongng.veil.users;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.UUID;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import dev.phongng.veil.api.ApiProblem;

@Service
public class Avatars {
	private static final int MAX_BYTES = 2 * 1024 * 1024;
	private static final int MAX_DIMENSION = 2048;
	private static final int AVATAR_DIMENSION = 256;
	private final JdbcClient db;
	private final ApplicationEventPublisher events;

	Avatars(JdbcClient db, ApplicationEventPublisher events) {
		this.db = db;
		this.events = events;
	}

	public byte[] get(UUID user) {
		return db.sql("SELECT image FROM user_avatars WHERE user_id = ?").param(user)
				.query((rs, row) -> rs.getBytes(1)).optional().orElseThrow(ApiProblem::missing);
	}

	void put(UUID user, MultipartFile file) {
		if (file.getSize() > MAX_BYTES) {
			throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "avatar_too_large", "Choose an image up to 2 MiB.");
		}
		var image = normalize(file);
		db.sql("""
				INSERT INTO user_avatars (user_id, image) VALUES (?, ?)
				ON CONFLICT (user_id) DO UPDATE SET image = EXCLUDED.image
				""").params(user, image).update();
		events.publishEvent(new Accounts.ProfileUpdated(user));
	}

	void delete(UUID user) {
		db.sql("DELETE FROM user_avatars WHERE user_id = ?").param(user).update();
		events.publishEvent(new Accounts.ProfileUpdated(user));
	}

	private byte[] normalize(MultipartFile file) {
		try (var input = new MemoryCacheImageInputStream(file.getInputStream())) {
			var readers = ImageIO.getImageReaders(input);
			if (!readers.hasNext()) {
				throw unsupported();
			}
			var reader = readers.next();
			try {
				String format = reader.getFormatName();
				if (!"JPEG".equalsIgnoreCase(format) && !"PNG".equalsIgnoreCase(format)) {
					throw unsupported();
				}
				reader.setInput(input, true, true);
				int width = reader.getWidth(0);
				int height = reader.getHeight(0);
				if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
					throw ApiProblem.field("file", "Use an image up to 2048 × 2048 pixels.");
				}
				double scale = Math.min(1.0, (double) AVATAR_DIMENSION / Math.max(width, height));
				var normalized = new BufferedImage(Math.max(1, (int) Math.round(width * scale)),
						Math.max(1, (int) Math.round(height * scale)), BufferedImage.TYPE_INT_ARGB);
				Graphics2D graphics = normalized.createGraphics();
				try {
					graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
					graphics.drawImage(reader.read(0), 0, 0, normalized.getWidth(), normalized.getHeight(), null);
				}
				finally {
					graphics.dispose();
				}
				var output = new ByteArrayOutputStream();
				ImageIO.write(normalized, "png", output);
				return output.toByteArray();
			}
			finally {
				reader.dispose();
			}
		}
		catch (IOException | IllegalArgumentException ex) {
			throw unsupported();
		}
	}

	private static ApiProblem unsupported() {
		return new ApiProblem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "invalid_avatar", "Choose a valid PNG or JPEG image.");
	}
}
