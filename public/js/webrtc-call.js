/**
 * LocalPros · public/js/webrtc-call.js
 * ---------------------------------------------------------------------------
 * Vanilla JS voice/video call UI. Socket.io carries signaling; PeerJS carries
 * the direct WebRTC media stream. All signaling payloads are re-authorized in
 * PostgreSQL by services/callSignaling.js.
 *
 * Expected DOM: views/partials/call-modal.ejs plus [data-call-button] elements
 * rendered next to accepted/active jobs on both dashboards.
 */
(function () {
  "use strict";

  var root = null;
  var socket = null;
  var peer = null;
  var peerPromise = null;
  var currentCall = null;
  var timerId = null;
  var alertTimer = null;
  var initialized = false;

  var PEER_CONNECT_TIMEOUT_MS = 10000;
  var SIGNAL_ACK_TIMEOUT_MS = 8000;

  function init() {
    if (initialized) return;
    initialized = true;
    root = document.querySelector("[data-webrtc-call]");
    if (!root) return;

    bindAlertClose();
    bindModalButtons();

    if (!window.io || !window.Peer || !window.bootstrap) {
      showAlert("Calling is temporarily unavailable. Please reload the page.");
      return;
    }

    socket = window.io();
    bindSocketEvents();

    document.addEventListener("click", function (event) {
      var button = event.target.closest("[data-call-button]");
      if (!button) return;
      event.preventDefault();
      startCall(button);
    });

    window.addEventListener("beforeunload", function () {
      if (currentCall) cleanupCall({ emitEnd: true });
      if (peer && typeof peer.destroy === "function") peer.destroy();
    });
  }

  /* ------------------------------------------------------------------ alerts */

  function bindAlertClose() {
    var close = root.querySelector("[data-call-alert-close]");
    if (!close) return;
    close.addEventListener("click", function () {
      var alert = root.querySelector("[data-call-alert]");
      if (alert) alert.hidden = true;
    });
  }

  function bindModalButtons() {
    var bindings = [
      ["[data-call-cancel]", cancelCall],
      ["[data-call-accept]", acceptCall],
      ["[data-call-decline]", declineCall],
      ["[data-call-hangup]", hangUp],
      ["[data-toggle-mute]", toggleMute],
      ["[data-toggle-camera]", toggleCamera],
    ];
    bindings.forEach(function (binding) {
      var button = root.querySelector(binding[0]);
      if (button) button.addEventListener("click", binding[1]);
    });
  }

  function showAlert(message) {
    var alert = root.querySelector("[data-call-alert]");
    var text = root.querySelector("[data-call-alert-text]");
    if (!alert || !text) return;

    text.textContent = message || "Something went wrong with the call.";
    alert.hidden = false;
    window.clearTimeout(alertTimer);
    alertTimer = window.setTimeout(function () {
      alert.hidden = true;
    }, 8000);
  }

  /* ------------------------------------------------------------------ modals */

  function modal(id) {
    var element = document.getElementById(id);
    if (!element || !window.bootstrap) return null;
    return window.bootstrap.Modal.getOrCreateInstance(element);
  }

  function showModal(id) {
    hideModals();
    var instance = modal(id);
    if (instance) instance.show();
  }

  function hideModals() {
    ["call-outgoing-modal", "call-incoming-modal", "call-active-modal"].forEach(
      function (id) {
        var instance = modal(id);
        if (instance) instance.hide();
      }
    );
  }

  function setText(selector, value) {
    var element = root.querySelector(selector);
    if (element) element.textContent = value;
  }

  function showOutgoing(call) {
    setText("[data-outgoing-name]", call.peerName);
    setText("[data-outgoing-type]", call.callType);
    showModal("call-outgoing-modal");
  }

  function showIncoming(call) {
    setText("[data-incoming-name]", call.peerName);
    setText("[data-incoming-type]", call.callType);
    showModal("call-incoming-modal");
  }

  function showActive(call) {
    setText("[data-active-name]", call.peerName);
    setText("[data-call-timer]", "00:00");
    startTimer();
    showModal("call-active-modal");
  }

  /* ------------------------------------------------------------------ signaling */

  function emitWithAck(event, payload) {
    return new Promise(function (resolve) {
      if (!socket) return resolve({ ok: false, error: "Not connected." });
      socket.timeout(SIGNAL_ACK_TIMEOUT_MS).emit(event, payload, function (err, response) {
        if (err) return resolve({ ok: false, error: "The call request timed out." });
        resolve(response || { ok: false });
      });
    });
  }

  function bindSocketEvents() {
    socket.on("call:accepted", function (payload) {
      if (!currentCall || currentCall.role !== "caller") return;
      if (!sameBooking(payload.bookingId)) return;
      answerAcceptedCall(payload);
    });

    socket.on("call:unavailable", function (payload) {
      if (!currentCall || currentCall.role !== "caller") return;
      if (!sameBooking(payload.bookingId)) return;
      cleanupCall({
        emitEnd: false,
        message: "The other person is offline right now. Please try again later.",
      });
    });

    socket.on("call:declined", function (payload) {
      if (!currentCall || currentCall.role !== "caller") return;
      if (!sameBooking(payload.bookingId)) return;
      cleanupCall({ emitEnd: false, message: "The call was declined." });
    });

    socket.on("call:ended", function (payload) {
      if (!currentCall || !sameBooking(payload.bookingId)) return;
      cleanupCall({ emitEnd: false, message: "The call has ended." });
    });

    socket.on("call:incoming", function (payload) {
      if (currentCall) {
        socket.emit("call:decline", {
          bookingId: payload.bookingId,
          callerUserId: payload.callerUserId,
        });
        return;
      }
      currentCall = {
        bookingId: payload.bookingId,
        role: "receiver",
        peerUserId: payload.callerUserId,
        peerName: payload.callerName || "LocalPros member",
        callType: normalizeType(payload.callType),
        localStream: null,
        peerCall: null,
      };
      showIncoming(currentCall);
    });

    socket.on("call:error", function (payload) {
      showAlert((payload && payload.error) || "The call could not be completed.");
    });
  }

  function sameBooking(bookingId) {
    return (
      Boolean(currentCall) &&
      String(currentCall.bookingId) === String(bookingId)
    );
  }

  function normalizeType(value) {
    return String(value || "").toLowerCase() === "video" ? "video" : "voice";
  }

  /* ------------------------------------------------------------------ PeerJS */

  function ensurePeer() {
    if (peer && peer.id) return Promise.resolve(peer);
    if (peerPromise) return peerPromise;

    peerPromise = fetchIceServers()
      .then(function (iceServers) {
        var userId =
          (root.getAttribute("data-call-current-user-id") || "guest").replace(
            /[^a-zA-Z0-9_-]/g,
            ""
          );
        var peerId =
          "lp_" +
          userId +
          "_" +
          Date.now() +
          "_" +
          Math.random().toString(36).slice(2, 8);
        var instance = new window.Peer(peerId, {
          config: { iceServers: iceServers },
          debug: 0,
        });

        instance.on("call", onPeerCall);
        instance.on("error", function (error) {
          console.error("[webrtc-call] PeerJS error:", error);
          showAlert("The call connection failed. Please try again.");
        });

        return new Promise(function (resolve, reject) {
          var finished = false;
          var timeout = window.setTimeout(function () {
            if (finished) return;
            finished = true;
            reject(new Error("Peer connection timed out."));
          }, PEER_CONNECT_TIMEOUT_MS);

          instance.once("open", function () {
            if (finished) return;
            finished = true;
            window.clearTimeout(timeout);
            peer = instance;
            resolve(instance);
          });

          instance.once("error", function (error) {
            if (finished) return;
            finished = true;
            window.clearTimeout(timeout);
            reject(error);
          });
        });
      })
      .catch(function (error) {
        peerPromise = null;
        peer = null;
        throw error;
      });

    return peerPromise;
  }

  function fetchIceServers() {
    return fetch("/api/webrtc-config", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    }).then(function (response) {
      if (!response.ok) throw new Error("ICE configuration unavailable.");
      return response.json();
    }).then(function (data) {
      return Array.isArray(data.iceServers) ? data.iceServers : [];
    });
  }

  /* ------------------------------------------------------------------ media */

  function getUserMedia(callType) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showAlert("This browser does not support in-app calls.");
      return Promise.reject(new Error("getUserMedia unsupported"));
    }

    var constraints = { audio: true, video: callType === "video" };
    return navigator.mediaDevices.getUserMedia(constraints).catch(function (error) {
      var message;
      if (error.name === "NotAllowedError" || error.name === "SecurityError") {
        message =
          "Microphone/camera access was blocked. Allow access in your browser settings, then try again.";
      } else if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
        message = "No microphone or camera was found on this device.";
      } else if (error.name === "NotReadableError") {
        message = "Your microphone or camera is being used by another app.";
      } else {
        message = "Could not access your microphone or camera. Please try again.";
      }
      showAlert(message);
      throw error;
    });
  }

  function attachLocalStream(stream, callType) {
    var audio = root.querySelector("[data-local-audio]");
    if (audio) {
      audio.srcObject = stream;
      audio.muted = true;
      var playAudio = audio.play();
      if (playAudio && playAudio.catch) playAudio.catch(function () {});
    }

    var videos = root.querySelector("[data-call-videos]");
    var cameraButton = root.querySelector("[data-toggle-camera]");
    if (callType === "video") {
      if (videos) videos.hidden = false;
      if (cameraButton) {
        cameraButton.hidden = false;
        cameraButton.textContent = "Camera off";
      }
      var localVideo = root.querySelector("[data-local-video]");
      if (localVideo) {
        localVideo.srcObject = stream;
        var playLocal = localVideo.play();
        if (playLocal && playLocal.catch) playLocal.catch(function () {});
      }
    } else {
      if (videos) videos.hidden = true;
      if (cameraButton) cameraButton.hidden = true;
    }
  }

  function attachRemoteStream(stream, callType) {
    var audio = root.querySelector("[data-remote-audio]");
    if (audio) {
      audio.srcObject = stream;
      var playAudio = audio.play();
      if (playAudio && playAudio.catch) playAudio.catch(function () {});
    }
    if (callType === "video") {
      var video = root.querySelector("[data-remote-video]");
      if (video) {
        video.srcObject = stream;
        var playVideo = video.play();
        if (playVideo && playVideo.catch) playVideo.catch(function () {});
      }
    }
  }

  function wirePeerCall(mediaCall) {
    if (!currentCall) return;
    currentCall.peerCall = mediaCall;

    mediaCall.on("stream", function (stream) {
      if (!currentCall) return;
      attachRemoteStream(stream, currentCall.callType);
    });

    mediaCall.on("close", function () {
      cleanupCall({ emitEnd: false, message: "The call has ended." });
    });

    mediaCall.on("error", function (error) {
      console.error("[webrtc-call] media error:", error);
      cleanupCall({ emitEnd: true, message: "The call connection was lost." });
    });
  }

  function onPeerCall(mediaCall) {
    if (!currentCall || currentCall.role !== "receiver" || !currentCall.localStream) {
      mediaCall.close();
      return;
    }
    mediaCall.answer(currentCall.localStream);
    wirePeerCall(mediaCall);
  }

  /* ------------------------------------------------------------------ flow */

  function startCall(button) {
    if (currentCall) {
      showAlert("Finish your current call before starting another one.");
      return;
    }

    var bookingId = Number(button.getAttribute("data-booking-id"));
    var targetUserId = Number(button.getAttribute("data-target-user-id"));
    if (!bookingId || !targetUserId) {
      showAlert("This booking is not ready for a call yet.");
      return;
    }

    currentCall = {
      bookingId: bookingId,
      role: "caller",
      peerUserId: targetUserId,
      peerName: button.getAttribute("data-target-name") || "the other person",
      callType: normalizeType(button.getAttribute("data-call-type")),
      localStream: null,
      peerCall: null,
    };
    showOutgoing(currentCall);

    emitWithAck("call:initiate", {
      bookingId: bookingId,
      targetUserId: targetUserId,
      callType: currentCall.callType,
    }).then(function (response) {
      if (!currentCall || !sameBooking(bookingId)) return;
      if (!response.ok) {
        cleanupCall({
          emitEnd: false,
          message: response.error || "The call could not be started.",
        });
      }
    });
  }

  function answerAcceptedCall(payload) {
    var call = currentCall;
    if (!payload.receiverPeerId) {
      cleanupCall({ emitEnd: true, message: "The call could not be connected." });
      return;
    }
    ensurePeer()
      .then(function (instance) {
        if (currentCall !== call) return null;
        return getUserMedia(call.callType).then(function (stream) {
          if (currentCall !== call) {
            stream.getTracks().forEach(function (track) {
              track.stop();
            });
            return null;
          }
          call.localStream = stream;
          attachLocalStream(stream, call.callType);
          showActive(call);
          var mediaCall = instance.call(payload.receiverPeerId, stream);
          wirePeerCall(mediaCall);
          return true;
        });
      })
      .catch(function () {
        if (currentCall !== call) return;
        cleanupCall({
          emitEnd: true,
          message: "Could not start the call. Please check your camera and microphone.",
        });
      });
  }

  function acceptCall() {
    var call = currentCall;
    if (!call || call.role !== "receiver") return;

    ensurePeer()
      .then(function (instance) {
        if (currentCall !== call) return null;
        return getUserMedia(call.callType).then(function (stream) {
          if (currentCall !== call) {
            stream.getTracks().forEach(function (track) {
              track.stop();
            });
            return null;
          }
          call.localStream = stream;
          attachLocalStream(stream, call.callType);
          showActive(call);
          return emitWithAck("call:accept", {
            bookingId: call.bookingId,
            callerUserId: call.peerUserId,
            receiverPeerId: instance.id,
          });
        });
      })
      .then(function (response) {
        if (!response || currentCall !== call) return;
        if (!response.ok) {
          cleanupCall({
            emitEnd: false,
            message: response.error || "That call is no longer available.",
          });
        }
      })
      .catch(function () {
        if (currentCall !== call) return;
        if (socket) {
          socket.emit("call:decline", {
            bookingId: call.bookingId,
            callerUserId: call.peerUserId,
          });
        }
        cleanupCall({
          emitEnd: false,
          message: "Could not answer the call. Please check your camera and microphone.",
        });
      });
  }

  function declineCall() {
    var call = currentCall;
    if (!call || call.role !== "receiver") return;
    if (socket) {
      socket.emit("call:decline", {
        bookingId: call.bookingId,
        callerUserId: call.peerUserId,
      });
    }
    cleanupCall({ emitEnd: false, message: "Call declined." });
  }

  function cancelCall() {
    cleanupCall({ emitEnd: true, message: "Call cancelled." });
  }

  function hangUp() {
    cleanupCall({ emitEnd: true, message: "Call ended." });
  }

  function toggleMute() {
    var button = root.querySelector("[data-toggle-mute]");
    if (!currentCall || !currentCall.localStream || !button) return;
    var track = currentCall.localStream.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    button.textContent = track.enabled ? "Mute" : "Unmute";
  }

  function toggleCamera() {
    var button = root.querySelector("[data-toggle-camera]");
    if (!currentCall || !currentCall.localStream || !button) return;
    var track = currentCall.localStream.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    button.textContent = track.enabled ? "Camera off" : "Camera on";
  }

  /* ------------------------------------------------------------------ cleanup */

  function startTimer() {
    window.clearInterval(timerId);
    if (!currentCall) return;
    var startedAt = Date.now();
    var label = root.querySelector("[data-call-timer]");

    function render() {
      if (!label || !currentCall) return;
      var seconds = Math.floor((Date.now() - startedAt) / 1000);
      var minutes = Math.floor(seconds / 60);
      var remainder = seconds % 60;
      label.textContent =
        String(minutes).padStart(2, "0") + ":" + String(remainder).padStart(2, "0");
    }

    render();
    timerId = window.setInterval(render, 1000);
  }

  function clearMediaElements() {
    if (!root) return;
    [
      "[data-local-audio]",
      "[data-remote-audio]",
      "[data-local-video]",
      "[data-remote-video]",
    ].forEach(function (selector) {
      var element = root.querySelector(selector);
      if (element) element.srcObject = null;
    });
  }

  function cleanupCall(options) {
    var settings = options || {};
    var call = currentCall;
    if (!call) return;
    currentCall = null;

    window.clearInterval(timerId);
    timerId = null;

    if (call.peerCall && typeof call.peerCall.close === "function") {
      try {
        call.peerCall.close();
      } catch (error) {
        /* already closed */
      }
    }

    if (call.localStream && typeof call.localStream.getTracks === "function") {
      call.localStream.getTracks().forEach(function (track) {
        track.stop();
      });
    }

    clearMediaElements();
    hideModals();

    if (settings.emitEnd && socket && call.peerUserId) {
      socket.emit("call:end", {
        bookingId: call.bookingId,
        targetUserId: call.peerUserId,
      });
    }
    if (settings.message) showAlert(settings.message);
  }

  /* ------------------------------------------------------------------ buttons */

  // PeerJS is deferred last so it cannot block the dashboard scripts that own
  // the mobile menu. Wait until DCL/load, when the CDN script has settled,
  // before touching window.Peer.
  document.addEventListener("DOMContentLoaded", init, { once: true });
  window.addEventListener("load", init, { once: true });
  if (document.readyState === "complete") init();

  /* Expose only the small control surface needed by the modal buttons. This is
     still external JS — no inline handlers are used in EJS. */
  window.LPCalls = {
    accept: acceptCall,
    decline: declineCall,
    cancel: cancelCall,
    hangUp: hangUp,
    toggleMute: toggleMute,
    toggleCamera: toggleCamera,
  };
})();
