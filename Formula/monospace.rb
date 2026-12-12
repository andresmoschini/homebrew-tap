class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.8/monospace-v0.1.8-aarch64-apple-darwin.tar.gz"
      sha256 "2edca02b0089c4b0b7db6440bedc32adbab00d83c06d76095d71d3460125c007"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.8/monospace-v0.1.8-x86_64-apple-darwin.tar.gz"
      sha256 "892d3d8dc62b5da698d9b85374bd0bf3874281ea2e5df62435fa3cf9cb8fa3a2"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.8/monospace-v0.1.8-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "efffb506eb286edc717d6460615fabf1df771b736092be0b22d278632f03f042"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.8/monospace-v0.1.8-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "3fdacae0bb3b2f46de0125fc52e1c75e851164426eab56ceaba1676e8387b60e"
    end
  end

  # The archive holds a single `monospace-v<version>-<target>/` directory, which Homebrew unwraps,
  # so the binary sits at the archive root by the time this runs.
  def install
    bin.install "monospace"
  end

  test do
    # The binary takes `usage: monospace [path]` and has no `--version` flag: its version is only
    # drawn in the running interface. An extra argument is rejected before the terminal is taken,
    # which makes this a non-interactive check of the argument parsing and the usage text.
    assert_match "usage: monospace [path]",
                 shell_output("#{bin}/monospace first-argument second-argument 2>&1", 1)
  end
end
