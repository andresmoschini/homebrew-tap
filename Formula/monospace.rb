class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.5/monospace-v0.1.5-aarch64-apple-darwin.tar.gz"
      sha256 "039c1dc94ca4ef9eacbf93678db25118c7a61374072860686ed5547c9a621a3c"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.5/monospace-v0.1.5-x86_64-apple-darwin.tar.gz"
      sha256 "80529a2205ab20e0586775838a370bcc4550a0d2686d98869c5b09e0e8c1843d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.5/monospace-v0.1.5-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "9ca684295f46fb35f144579cbdd99adba2edb0fb65f1cc3120723cf7da1edbee"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.5/monospace-v0.1.5-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "631e4710e7cfaa9d52343cf0ad900b93dfe379633380d1758c705de5d58d7ec8"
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
