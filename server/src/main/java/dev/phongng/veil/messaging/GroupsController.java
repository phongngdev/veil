package dev.phongng.veil.messaging;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.phongng.veil.auth.Sessions;

@RestController
@RequestMapping("/api/v1")
class GroupsController {
	private final GroupService groups;

	GroupsController(GroupService groups) {
		this.groups = groups;
	}

	record CreateGroup(String title, List<UUID> memberIds, Boolean allowMemberInvite, Boolean inviteLinksEnabled) {}
	record UpdateGroup(String title, Boolean allowMemberInvite, Boolean inviteLinksEnabled) {}
	record AddMember(UUID userId) {}
	record UpdateRole(String role) {}
	record TransferOwnership(UUID newOwnerUserId) {}
	record LeaveGroup(Boolean dissolve) {}
	record CreateInvite(Integer expiresInHours, Integer maxUses) {}

	@PostMapping(path = "/conversations/groups", consumes = "application/json")
	@ResponseStatus(HttpStatus.CREATED)
	MessagingService.ConversationView createGroup(
			@AuthenticationPrincipal Sessions.Principal principal,
			@RequestBody CreateGroup body) {
		return groups.createGroup(principal.userId(), body.title(), body.memberIds(),
				body.allowMemberInvite(), body.inviteLinksEnabled());
	}

	@GetMapping("/conversations/{conversationId}/members")
	List<GroupService.GroupMemberView> listMembers(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId) {
		return groups.listMembers(principal.userId(), conversationId);
	}

	@PatchMapping(path = "/conversations/{conversationId}", consumes = "application/json")
	MessagingService.ConversationView updateGroup(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody UpdateGroup body) {
		return groups.updateGroup(principal.userId(), conversationId, body.title(),
				body.allowMemberInvite(), body.inviteLinksEnabled());
	}

	@PostMapping(path = "/conversations/{conversationId}/members", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void addMember(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody AddMember body) {
		groups.addMember(principal.userId(), conversationId, body.userId());
	}

	@PatchMapping(path = "/conversations/{conversationId}/members/{userId}", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void updateMemberRole(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID userId,
			@RequestBody UpdateRole body) {
		groups.updateMemberRole(principal.userId(), conversationId, userId, body.role());
	}

	@DeleteMapping("/conversations/{conversationId}/members/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removeMember(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID userId) {
		groups.removeMember(principal.userId(), conversationId, userId);
	}

	@PostMapping(path = "/conversations/{conversationId}/transfer-ownership", consumes = "application/json")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void transferOwnership(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody TransferOwnership body) {
		groups.transferOwnership(principal.userId(), conversationId, body.newOwnerUserId());
	}

	@PostMapping("/conversations/{conversationId}/leave")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void leaveGroup(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody(required = false) LeaveGroup body) {
		boolean dissolve = body != null && Boolean.TRUE.equals(body.dissolve());
		groups.leaveGroup(principal.userId(), conversationId, dissolve);
	}

	@GetMapping("/conversations/{conversationId}/invites")
	List<GroupService.GroupInviteView> listInvites(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId) {
		return groups.listInvites(principal.userId(), conversationId);
	}

	@PostMapping("/conversations/{conversationId}/invites")
	@ResponseStatus(HttpStatus.CREATED)
	GroupService.GroupInviteView createInvite(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@RequestBody(required = false) CreateInvite body) {
		Integer expires = body != null ? body.expiresInHours() : null;
		Integer maxUses = body != null ? body.maxUses() : null;
		return groups.createInvite(principal.userId(), conversationId, expires, maxUses);
	}

	@DeleteMapping("/conversations/{conversationId}/invites/{inviteId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void revokeInvite(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable UUID conversationId,
			@PathVariable UUID inviteId) {
		groups.revokeInvite(principal.userId(), conversationId, inviteId);
	}

	@GetMapping("/invites/{code}")
	GroupService.InvitePreviewView previewInvite(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable String code) {
		return groups.previewInvite(principal.userId(), code);
	}

	@PostMapping("/invites/{code}/join")
	MessagingService.ConversationView joinInvite(
			@AuthenticationPrincipal Sessions.Principal principal,
			@PathVariable String code) {
		return groups.joinByInvite(principal.userId(), code);
	}
}
