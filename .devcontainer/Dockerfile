# Keep these pins equal to mise.toml (Node, just) and package.json (pnpm).
FROM node:24.22.2-bookworm

# `just check` runs the Python script tests.
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
# Enabled as root so `just install` finds the links in place and does not need to write to /usr/local/bin.
RUN corepack enable

RUN set -eu; \
    case "$(dpkg --print-architecture)" in \
      amd64) target=x86_64 just=409044617b6f06517c1035e55ca38c8c856ff8b650e41bc2aa1ef82d5903a23e ;; \
      arm64) target=aarch64 just=23871b1702bfd550fb5f901778fd4290ecf2ee034a45a889fbe96d89b188086d ;; \
      *) echo "Unsupported architecture: $(dpkg --print-architecture)" >&2; exit 1 ;; \
    esac; \
    curl --fail --location --proto '=https' --tlsv1.2 --retry 8 --retry-delay 10 --retry-all-errors --max-time 60 --output /tmp/just.tar.gz \
      "https://github.com/casey/just/releases/download/1.59.0/just-1.59.0-$target-unknown-linux-musl.tar.gz"; \
    echo "$just  /tmp/just.tar.gz" | sha256sum -c -; \
    tar --no-same-owner -xzf /tmp/just.tar.gz -C /usr/local/bin just; \
    rm /tmp/just.tar.gz; \
    just --version

# The docker-in-docker feature's daemon, which `just dev` needs, cannot use legacy iptables on kernels without its nat table.
RUN mkdir -p /etc/docker && printf '{ "firewall-backend": "nftables" }\n' > /etc/docker/daemon.json
