package com.inclineyou.inclineyou_backend.core.payment.dto;

/** Every client with a delivered session or a payment in the span — {@code topClients} without the cap, plus gym. */
public record ClientEarning(String clientId, String clientName, boolean gym, int sessions, String collected, String yours) {}
