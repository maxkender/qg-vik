"""Écrit le parcours « cours » numéro k : on descend de k œuvres dans le fil, puis on lit le cours de celle-là."""
import sys

k = int(sys.argv[1])
base = open(".github/maestro/artura-cours.yaml").read()
head, sep, body = base.partition("---\n")
swipes = "".join(
    f"""- swipe:
    start: "50%,80%"
    end: "50%,25%"
    duration: 400
- waitForAnimationToEnd:
    timeout: 1500
"""
    for _ in range(k)
)
# Les gestes de descente passent avant le premier toucher sur « Découvrir l'histoire » (le repère du début de la vidéo).
i = body.index("- tapOn:")
print(head + sep + body[:i] + swipes + body[i:], end="")
