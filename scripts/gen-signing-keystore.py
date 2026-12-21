#!/usr/bin/env python3
"""Deterministically regenerate the Android release signing keystore.

The RSA key is derived from the RELEASE_KEYSTORE_PASSWORD secret, so CI
rebuilds the identical key (and certificate fingerprint published in
public/.well-known/assetlinks.json) on every run without storing a
keystore file. Changing that secret changes the signing identity.
Requires: pip install cryptography
"""
import hashlib, hmac, os, datetime
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography import x509
from cryptography.x509.oid import NameOID

seed = os.environ["RELEASE_KEYSTORE_PASSWORD"].encode()
E = 65537
SMALL = [2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53,59,61,67,71,73,79,83,89,97]

def expand(label, nbytes):
    out = b""; i = 0
    while len(out) < nbytes:
        out += hmac.new(seed, f"{label}-{i}".encode(), hashlib.sha256).digest(); i += 1
    return out[:nbytes]

def is_probable_prime(n):
    for p in SMALL:
        if n % p == 0: return n == p
    d = n - 1; r = 0
    while d % 2 == 0: d //= 2; r += 1
    for a in SMALL[:16]:
        x = pow(a, d, n)
        if x in (1, n - 1): continue
        for _ in range(r - 1):
            x = x * x % n
            if x == n - 1: break
        else:
            return False
    return True

def gen_prime(idx):
    counter = 0
    while True:
        cand = int.from_bytes(expand(f"pocket-notes-rsa-{idx}-{counter}", 128), "big")
        cand |= (1 << 1023) | (1 << 1022) | 1
        if (cand - 1) % E != 0 and is_probable_prime(cand):
            return cand
        counter += 1

p, q = gen_prime(1), gen_prime(2)
if p < q: p, q = q, p
n = p * q
d = pow(E, -1, (p - 1) * (q - 1))
key = rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p),
                            rsa.RSAPublicNumbers(E, n)).private_key()
name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Pocket Notes"),
                  x509.NameAttribute(NameOID.ORGANIZATION_NAME, "3bot"),
                  x509.NameAttribute(NameOID.COUNTRY_NAME, "SA")])
cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
        .public_key(key.public_key()).serial_number(1)
        .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
        .not_valid_after(datetime.datetime(2054, 1, 1, tzinfo=datetime.timezone.utc))
        .sign(key, hashes.SHA256()))
data = pkcs12.serialize_key_and_certificates(
    b"pocketnotes", key, cert, None,
    serialization.BestAvailableEncryption(seed))
open("android.keystore", "wb").write(data)
fp = cert.fingerprint(hashes.SHA256()).hex().upper()
print(":".join(fp[i:i+2] for i in range(0, len(fp), 2)))
