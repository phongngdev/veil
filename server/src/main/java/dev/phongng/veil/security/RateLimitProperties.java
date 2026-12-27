package dev.phongng.veil.security;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "veil.rate-limit")
public class RateLimitProperties {
	private boolean failClosed = true;
	private long passwordChange = 5;
	private long emailSend = 5;
	private long emailVerify = 10;
	private long passwordForgotIp = 10;
	private long passwordForgotEmail = 5;
	private long passwordReset = 10;
	private long userSearch = 30;
	private long friendRequest = 20;
	private long attachmentUpload = 20;
	private long groupCreate = 10;
	private long inviteLookup = 20;
	private long iceServers = 30;
	private long wsTicket = 60;
	private long wsMessage = 60;
	private long wsReaction = 60;
	private long wsTyping = 120;
	private long wsCallInvite = 10;
	private long wsCallSignal = 120;
	private long aiRequest = 20;
	private int wsMaxConnectionsPerUser = 10;

	public boolean isFailClosed() {
		return failClosed;
	}

	public void setFailClosed(boolean failClosed) {
		this.failClosed = failClosed;
	}

	public long getPasswordChange() {
		return passwordChange;
	}

	public void setPasswordChange(long passwordChange) {
		this.passwordChange = passwordChange;
	}

	public long getEmailSend() {
		return emailSend;
	}

	public void setEmailSend(long emailSend) {
		this.emailSend = emailSend;
	}

	public long getEmailVerify() {
		return emailVerify;
	}

	public void setEmailVerify(long emailVerify) {
		this.emailVerify = emailVerify;
	}

	public long getPasswordForgotIp() {
		return passwordForgotIp;
	}

	public void setPasswordForgotIp(long passwordForgotIp) {
		this.passwordForgotIp = passwordForgotIp;
	}

	public long getPasswordForgotEmail() {
		return passwordForgotEmail;
	}

	public void setPasswordForgotEmail(long passwordForgotEmail) {
		this.passwordForgotEmail = passwordForgotEmail;
	}

	public long getPasswordReset() {
		return passwordReset;
	}

	public void setPasswordReset(long passwordReset) {
		this.passwordReset = passwordReset;
	}

	public long getUserSearch() {
		return userSearch;
	}

	public void setUserSearch(long userSearch) {
		this.userSearch = userSearch;
	}

	public long getFriendRequest() {
		return friendRequest;
	}

	public void setFriendRequest(long friendRequest) {
		this.friendRequest = friendRequest;
	}

	public long getAttachmentUpload() {
		return attachmentUpload;
	}

	public void setAttachmentUpload(long attachmentUpload) {
		this.attachmentUpload = attachmentUpload;
	}

	public long getGroupCreate() {
		return groupCreate;
	}

	public void setGroupCreate(long groupCreate) {
		this.groupCreate = groupCreate;
	}

	public long getInviteLookup() {
		return inviteLookup;
	}

	public void setInviteLookup(long inviteLookup) {
		this.inviteLookup = inviteLookup;
	}

	public long getIceServers() {
		return iceServers;
	}

	public void setIceServers(long iceServers) {
		this.iceServers = iceServers;
	}

	public long getWsTicket() {
		return wsTicket;
	}

	public void setWsTicket(long wsTicket) {
		this.wsTicket = wsTicket;
	}

	public long getWsMessage() {
		return wsMessage;
	}

	public void setWsMessage(long wsMessage) {
		this.wsMessage = wsMessage;
	}

	public long getWsReaction() {
		return wsReaction;
	}

	public void setWsReaction(long wsReaction) {
		this.wsReaction = wsReaction;
	}

	public long getWsTyping() {
		return wsTyping;
	}

	public void setWsTyping(long wsTyping) {
		this.wsTyping = wsTyping;
	}

	public long getWsCallInvite() {
		return wsCallInvite;
	}

	public void setWsCallInvite(long wsCallInvite) {
		this.wsCallInvite = wsCallInvite;
	}

	public long getWsCallSignal() {
		return wsCallSignal;
	}

	public void setWsCallSignal(long wsCallSignal) {
		this.wsCallSignal = wsCallSignal;
	}

	public long getAiRequest() {
		return aiRequest;
	}

	public void setAiRequest(long aiRequest) {
		this.aiRequest = aiRequest;
	}

	public int getWsMaxConnectionsPerUser() {
		return wsMaxConnectionsPerUser;
	}

	public void setWsMaxConnectionsPerUser(int wsMaxConnectionsPerUser) {
		this.wsMaxConnectionsPerUser = wsMaxConnectionsPerUser;
	}
}
